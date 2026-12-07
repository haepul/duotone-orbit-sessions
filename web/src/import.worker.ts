import { unzipSync, strFromU8 } from 'fflate'
import { parseChart, compileChart } from './chart'
import type { Level } from './levels'
import { archiveAliases, normalizedPath as norm, plainTitle } from './import-paths'

type Input = { path: string; blob: Blob }
type Archive = { bytes: Uint8Array; entries: Map<string, Entry> }
type Entry = { path: string; blob?: Blob; archive?: Archive; size: number; aliases?: string[] }
const sound = /\.(ogg|oga|mp3|wav|aac|m4a|flac|opus|webm)$/i
const picture = /\.(png|jpe?g|webp|gif|bmp|avif)$/i
const chartFile = /\.(adofai|json)$/i
const images = ['previewImage','previewIcon','decorationImage','bgImage','image','trackTexture','customImage']
const music = ['sound','hitsound','filename','customHitsound','holdStartSound','holdMidSound','holdEndSound']
const limit = 300 * 1024 * 1024

function mime(path:string) {
  const ext=path.split('.').pop()!.toLowerCase()
  const types: Record<string,string>={jpg:'image/jpeg',jpeg:'image/jpeg',mp3:'audio/mpeg',m4a:'audio/mp4',oga:'audio/ogg'}
  return types[ext] || (picture.test(path)?'image/':sound.test(path)?'audio/':'application/')+ext
}
function packedBlob(bytes:Uint8Array,path:string) {
  return new Blob([bytes as Uint8Array<ArrayBuffer>], {type:mime(path)})
}
function content(data:Uint8Array) {
  if(data[0]===255 && data[1]===254)return new TextDecoder('utf-16le').decode(data)
  if(data[0]===254 && data[1]===255)return new TextDecoder('utf-16be').decode(data)
  const raw=strFromU8(data)
  if(raw.includes('�'))try{return new TextDecoder('euc-kr',{fatal:true}).decode(data)}catch{}
  return raw
}
async function index(inputs:Input[]) {
  const files:Entry[]=[], archives:Archive[]=[]
  let chartBytes=0
  for(const input of inputs) {
    if(!/\.zip$/i.test(input.path)){files.push({...input,size:input.blob.size});continue}
    const ar:Archive={bytes:new Uint8Array(await input.blob.arrayBuffer()),entries:new Map()}
    archives.push(ar)
    // Pass one inflates only chart text. Unused images, backups and audio stay compressed.
    const data=unzipSync(ar.bytes,{filter:f=>{
      if(/(?:^|\/)__MACOSX\/|(?:^|\/)\._/.test(f.name))return false
      if(!picture.test(f.name)&&!sound.test(f.name)&&!chartFile.test(f.name))return false
      const e:Entry={path:f.name,archive:ar,size:f.originalSize,aliases:archiveAliases(f.name)}
      ar.entries.set(f.name,e);files.push(e)
      if(!chartFile.test(f.name))return false
      chartBytes+=f.originalSize
      if(chartBytes>48*1024*1024)throw Error('채보 텍스트가 48MB를 넘습니다.')
      return true
    }})
    for(const [path,bytes] of Object.entries(data))ar.entries.get(path)!.blob=packedBlob(bytes,path)
  }
  return {files,archives}
}
function resolver(files:Entry[],chart:Entry){
  const paths=new Map<string,Entry>(), basenames=new Map<string,Set<Entry>>()
  for(const f of files){
    for(const p of [f.path,...(f.aliases||[])]){
      const key=norm(p),base=key.split('/').pop()!
      paths.set(key,f)
      if(!basenames.has(base))basenames.set(base,new Set())
      basenames.get(base)!.add(f)
    }
  }
  const dirs=[chart.path,...(chart.aliases||[])].map(p=>p.replaceAll('\\','/').split('/').slice(0,-1).join('/'))
  return (raw:string,type:RegExp)=>{
    const name=raw.trim().replaceAll('\\','/')
    if(!name)return
    const candidates=[name]
    try{const decoded=decodeURIComponent(name);if(name!==decoded)candidates.push(decoded)}catch{}
    if(type===picture)for(const ref of [...candidates])if(!picture.test(ref))
      for(const ext of ['png','jpg','jpeg','webp','gif','bmp','avif'])candidates.push(ref+'.'+ext)
    for(const ref of candidates){
      for(const dir of dirs){
        const e=paths.get(norm(dir+'/'+ref))
        if(e&&type.test(e.path))return e
      }
      const root=paths.get(norm(ref))
      if(root&&type.test(root.path))return root
    }
    for(const ref of candidates){
      const matches=basenames.get(norm(ref).split('/').pop()!)
      if(matches?.size===1){const e=[...matches][0];if(type.test(e.path))return e}
    }
  }
}
self.onmessage=async (event:MessageEvent<{files:Input[]}>)=>{
  try{
    const {files,archives}=await index(event.data.files)
    const charts=files.filter(f=>/\.adofai$/i.test(f.path))
    if(!charts.length)charts.push(...files.filter(f=>/\.json$/i.test(f.path)))
    if(!charts.length)throw Error('.adofai 채보 파일을 찾을 수 없습니다.')
    const results:Level[]=[],timelines:ReturnType<typeof compileChart>[]=[],issues:string[]=[]
    const needed=new Set<Entry>()
    const pending:{level:Level; key:string; entry:Entry; field:'audio'|'images'|'sounds'}[]=[]
    for(const file of charts){
      try{
        const raw=content(new Uint8Array(await file.blob!.arrayBuffer()))
        const data=parseChart(raw), timeline=compileChart(data)
        const scope=files.filter(f=>f.archive===file.archive),resolve=resolver(scope,file)
        const report=new Set([...timeline.warnings,...timeline.blockers])
        const level:Level={id:crypto.randomUUID(),title:plainTitle(data.settings.song)||file.path.split('/').pop()!,
          chartPath:file.path,artist:plainTitle(data.settings.artist)||'로컬 채보',difficulty:'커스텀',color:results.length%3,
          raw,images:Object.create(null),sounds:Object.create(null),report:[]}
        const link=(entry:Entry,key:string,field:'audio'|'images'|'sounds')=>{needed.add(entry);pending.push({level,key,field,entry})}
        const song=String(data.settings.songFilename||'')
        const tracks=scope.filter(e=>sound.test(e.path))
        const audio=resolve(song,sound)||(!song&&tracks.length===1?tracks[0]:undefined)
        if(audio)link(audio,song,'audio')
        else report.add(song?'음원을 찾지 못해 가이드 비트로 재생합니다 · '+song:'음원이 없어 가이드 비트로 재생합니다.')
        const seen=new Set<string>()
        for(const obj of [data.settings,...data.actions,...data.decorations]){
          for(const key of [...images,...music]){
            const ref=obj[key]
            const isImage=images.includes(key)
            if(typeof ref!=='string'||!ref.trim()||(!isImage&&!sound.test(ref)))continue
            const id=(isImage?'i':'a')+ref
            if(seen.has(id))continue
            seen.add(id)
            const asset=resolve(ref,isImage?picture:sound)
            if(asset)link(asset,ref,isImage?'images':'sounds')
            else report.add('에셋을 찾지 못했습니다 · '+ref)
          }
        }
        level.report=[...report];results.push(level);timelines.push(timeline)
      }catch(e){issues.push(file.path+' · '+String(e instanceof Error?e.message:e))}
    }
    if(!results.length)throw Error(issues.join('\n'))
    if([...needed].reduce((n,e)=>n+e.size,0)>limit)throw Error('이 채보가 사용하는 음원과 이미지가 300MB를 넘습니다.')
    for(const ar of archives){
      const data=unzipSync(ar.bytes,{filter:f=>needed.has(ar.entries.get(f.name)!)})
      for(const [path,bytes] of Object.entries(data))ar.entries.get(path)!.blob=packedBlob(bytes,path)
    }
    for(const p of pending){
      if(p.field==='audio')p.level.audio=p.entry.blob
      else p.level[p.field]![p.key]=p.entry.blob!
    }
    self.postMessage({results,timelines,issues})
  }catch(e){self.postMessage({error:e instanceof Error?e.message:String(e)})}
}
