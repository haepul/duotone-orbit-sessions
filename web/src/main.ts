import './style.css'
import './station.css'
import {gameplayStroke, keyLabel, type KeyMode} from './keybindings'
import { shell } from './layout'
import { icon } from './icons'
import { el, escapeHtml as esc, toast } from './dom'
import { builtins, cover, formatTime, timeline, cacheTimeline, type Level } from './levels'
import { StageRenderer } from './render'
import { GameEngine, type PlayView } from './play'
import { defaults, SaveManager, type Preferences, type RecordEntry } from './storage'
import { LevelEditor } from './editor'
import { compatibilityTable, type Timeline } from './chart'
import ImportWorker from './import.worker?worker&inline'

el('app').innerHTML = shell
let prefs: Preferences = { ...defaults, keys: [...defaults.keys] }
const levels = [...builtins],
  records: RecordEntry[] = []
let selected = levels[0],
  page = 'station',
  modalKind = '',
  lastState = '',
  activeCapture = false,
  oldVolume = 0.65
const store = new SaveManager(),
  game = new GameEngine(),
  renderer = new StageRenderer(el('canvas-host')),
  dialog = el<HTMLDialogElement>('modal')
const editor = new LevelEditor(
  async (level, play) => {
    await store.put('levels', level.id, level)
    addLevel(level)
    list()
    if (play) {
      select(level)
      navigate('station')
      if (!timeline(level).blockers.length) await action()
    } else toast('라이브러리에 저장했습니다.')
  },
  () => selected,
)
function addLevel(l: Level) {
  const index = levels.findIndex((x) => x.id === l.id)
  if (index === -1) levels.push(l)
  else levels[index] = l
}
function pref() {
  game.configure(prefs)
  renderer.setQuality(prefs.quality)
  el<HTMLInputElement>('volume').value = String(Math.round(prefs.volume * 100))
  el('speed').textContent = prefs.speed.toFixed(2) + '×'
  el('mute').innerHTML = icon(prefs.volume ? 'sound' : 'mute')
  el('mute').setAttribute('aria-label', prefs.volume ? '음소거' : '음소거 해제')
  el('mute').title = prefs.volume ? '음소거' : '음소거 해제'
  document.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) => {
    const active = b.dataset.mode === prefs.mode
    b.classList.toggle('selected', active)
    b.setAttribute('aria-pressed', String(active))
  })
  const key = el('keyhint').previousElementSibling
  if (key) key.textContent = prefs.keyMode==='allow' ? prefs.keys.map(keyLabel).slice(0,3).join(' / ') : prefs.keyMode==='exclude' ? '제외 키 외 전체' : '모든 키'
}
function savePrefs() {
  pref()
  void store.put('preferences', 'main', prefs).catch(() => toast('설정을 이 기기에 저장할 수 없습니다.'))
}
const artUrls = new Map<Blob,string>()
function jacket(level: Level) {
  const settings=timeline(level).settings
  const photo=[settings.previewImage,settings.previewIcon,settings.bgImage].map(k=>level.images?.[k]).find(Boolean)
  if (photo) {
    if(!artUrls.has(photo))artUrls.set(photo,URL.createObjectURL(photo))
    return '<img class="art" alt="" loading="lazy" decoding="async" src="'+artUrls.get(photo)+'">'
  }
  return '<canvas class="art" data-cover="'+Number(level.color)+'" aria-hidden="true"></canvas>'
}
function filterTracks() {
  const query = el<HTMLInputElement>('track-search').value.trim().toLocaleLowerCase()
  let count = 0
  for (const row of document.querySelectorAll<HTMLButtonElement>('#tracklist [data-level]')) {
    const level = levels[Number(row.dataset.level)]
    row.hidden = !(level.title + ' ' + level.artist).toLocaleLowerCase().includes(query)
    if (!row.hidden) count++
  }
  el('track-empty').hidden = count > 0
}
function list() {
  el('trackcount').textContent = String(levels.length).padStart(2, '0')
  el('tracklist').innerHTML = levels
    .map(
      (l, i) =>
        `<button class="trackrow ${l === selected ? 'selected' : ''}" data-level="${i}" aria-pressed="${l === selected}">${jacket(l)}<span class="rowtxt"><strong>${esc(l.title)}</strong><small><span class="level-tag t${l.color}">${esc(l.difficulty)}</span><i></i>${Number(timeline(l).bpm)} BPM</small></span>${l === selected ? '<span class="equalizer"><i></i><i></i><i></i></span>' : '<span class="rownum">' + String(i + 1).padStart(2, '0') + '</span>'}</button>`,
    )
    .join('')
  el('track-search').oninput = filterTracks
  filterTracks()
  el('library-grid').innerHTML = levels
    .map(
      (l, i) =>
        `<button class="album ${l === selected ? 'selected' : ''}" data-album="${i}">${jacket(l)}<div><strong>${esc(l.title)}</strong><p>${esc(l.artist)} · ${esc(l.difficulty)}</p><small>${timeline(l).bpm} BPM &nbsp; / &nbsp; ${formatTime(timeline(l).duration)} &nbsp; / &nbsp; ${timeline(l).tiles.length - 1} 타일</small></div></button>`,
    )
    .join('')
  document
    .querySelectorAll<HTMLCanvasElement>('[data-cover]')
    .forEach((c) => cover(c, Number(c.dataset.cover)))
  document
    .querySelectorAll<HTMLButtonElement>('[data-level]')
    .forEach((b) => (b.onclick = () => select(levels[Number(b.dataset.level)])))
  document.querySelectorAll<HTMLButtonElement>('[data-album]').forEach(
    (b) =>
      (b.onclick = () => {
        select(levels[Number(b.dataset.album)])
        navigate('station')
      }),
  )
}
function select(l: Level) {
  selected = l
  const tl = timeline(l)
  lastState = ''
  renderer.setAssets(l.images)
  renderer.setChart(tl)
  game.load(tl, { song: l.song, audio: l.audio, sounds: l.sounds })
  el('trackname').textContent = l.title
  el('trackauthor').textContent = l.artist
  el('trackcode').textContent =
    (l.id.startsWith('builtin-') ? 'ORIGINAL TRACK' : 'CUSTOM TRACK') +
    '   /   ' +
    String(levels.indexOf(l) + 1).padStart(2, '0')
  el('duration').textContent = formatTime(tl.duration)
  list()
  update(game.view())
  frameData(game.view())
  if (tl.blockers.length || l.report?.length) report(l)
}
function navigate(next: string) {
  if (page !== next) suspendGame()
  page = next
  for (const name of ['station', 'library', 'editor']) el(name + '-page').hidden = name !== next
  document.querySelectorAll<HTMLButtonElement>('[data-page]').forEach((b) => {
    b.classList.toggle('active', b.dataset.page === next)
    b.setAttribute('aria-current', b.dataset.page === next ? 'page' : 'false')
  })
  if (next === 'editor') editor.open()
  if (next === 'station') requestAnimationFrame(() => renderer.setView(game.view()))
}
function suspendGame() {
  if (game.view().state === 'loading') game.stop()
  else if (game.active) game.pause()
}
function modal(kind: string, title: string, content: string) {
  suspendGame()
  modalKind = kind
  el('modal-title').textContent = title
  el('modal-body').innerHTML = content
  if (!dialog.open) dialog.showModal()
}
function dismiss() {
  dialog.close()
}
el('close-modal').onclick = dismiss
dialog.addEventListener('click', (e) => {
  if (e.target === dialog) {
    const r = dialog.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dismiss()
  }
})
dialog.addEventListener('close', () => {
  activeCapture = false
  modalKind = ''
})
function compat() {
  modal(
    'compat',
    '이벤트 호환성',
    `<div class="compat-table">${compatibilityTable.map((r) => '<div><b>' + esc(r[0]) + '</b><strong>' + esc(r[1]) + '</strong><p>' + esc(r[2]) + '</p></div>').join('')}</div>`,
  )
}
function report(level: Level) {
  const t = timeline(level),
    blocked = t.blockers.length > 0
  const warnings = [...new Set([...t.warnings, ...(level.report || [])])].filter(
    (w) => !t.blockers.includes(w),
  )
  const notice = blocked
    ? '이 채보의 타이밍을 재현할 수 없어 플레이가 차단되었습니다.'
    : warnings.length
      ? '음원과 타일을 분석했습니다. 연출 차이는 아래에서 확인하세요.'
      : '음원과 타일을 분석했습니다.'
  const rows = (items: string[]) => items.map((m) => '<li>' + esc(m) + '</li>').join('')
  modal(
    'report',
    '채보 호환성 보고서',
    '<h3>' +
      esc(level.title) +
      '</h3><p class="' +
      (blocked ? 'warn' : '') +
      '">' +
      notice +
      '</p>' +
      '<div class="report-meta">' +
      (t.tiles.length - 1) +
      ' 타일 · ' +
      t.bpm +
      ' BPM · 첫 입력 ' +
      t.tiles[1].time.toFixed(3) +
      '초<br>' +
      (level.audio ? '연결 음원 · ' + esc(t.settings.songFilename || '선택한 파일') : '가이드 비트') +
      ' · 이미지 ' + Object.keys(level.images ?? {}).length + '개' +
      '</div>' +
      (blocked ? '<ul class="report warn">' + rows(t.blockers) + '</ul>' : '') +
      (warnings.length
        ? '<details><summary>연출·파일 경고 ' +
          warnings.length +
          '개</summary><ul class="report">' +
          rows(warnings) +
          '</ul></details>'
        : '') +
      '<div class="buttonrow">' +
      (blocked
        ? ''
        : '<button id="report-play" class="primary">' + icon('play', 14) + '바로 플레이</button>') +
      '<button id="report-ok" class="secondary">확인</button><button id="view-compat" class="textbutton">이벤트 호환성 표</button></div>',
  )
  el('view-compat').onclick = compat
  el('report-ok').onclick = dismiss
  const launch = document.getElementById('report-play')
  if (launch)
    launch.onclick = () => {
      dismiss()
      void action()
    }
}
function keySettings(){
  const mode=prefs.keyMode
  const chips=mode==='exclude'?prefs.excludedKeys:prefs.keys
  const options=[['all','모든 키 사용'],['exclude','지정한 키 제외'],['allow','지정한 키만 사용']]
  const chooser=options.map(([v,label])=>'<option value="'+v+'" '+(v===mode?'selected':'')+'>'+label+'</option>').join('')
  const list=chips.map((k,i)=>'<button class="keychip" title="목록에서 제거" data-key="'+i+'">'+esc(keyLabel(k))+'</button>').join('')
  return '<div class="binding-box"><label class="settingrow"><b>키 제한</b><select id="key-mode">'+chooser+'</select></label>'
    +'<p>문자·숫자·방향키·숫자패드로 같은 박자를 입력합니다. 왼쪽과 오른쪽 Shift도 각각 사용할 수 있습니다.</p>'
    +(mode==='all'?'':'<div class="settingrow"><span>'+(mode==='allow'?'허용한 키':'제외한 키')+'</span><button id="capture" class="secondary">키 추가</button></div><div class="keys">'+(list||'<small>등록된 키 없음</small>')+'</div>')
    +'<small>Esc는 일시 정지, Tab은 화면 이동에 사용합니다. 시스템·브라우저 단축키는 예약됩니다.</small></div>'
}
function settings() {
  const opts = (values: string[], labels: string[], v: string) =>
    values
      .map(
        (x, i) =>
          '<option value="' + x + '" ' + (v === x ? 'selected' : '') + '>' + labels[i] + '</option>',
      )
      .join('')
  modal(
    'settings',
    '플레이 설정',
    `<label class="settingrow">판정 난이도<select id="difficulty">${opts(['lenient', 'normal', 'strict'], ['너그럽게', '표준', '엄격하게'], prefs.difficulty)}</select></label><label class="settingrow"><span>입력 보정 (ms)<small>양수로 설정하면 늦은 입력을 보정합니다.</small></span><input id="inputOffsetMs" type="number" min="-500" max="500" value="${prefs.inputOffsetMs}"></label><label class="settingrow"><span>화면 보정 (ms)<small>양수로 설정하면 궤도를 앞당겨 표시합니다.</small></span><input id="visualOffsetMs" type="number" min="-500" max="500" value="${prefs.visualOffsetMs}"></label><label class="settingrow">렌더링 품질<select id="quality">${opts(['auto', 'low', 'high'], ['자동', '절전', '높음'], prefs.quality)}</select></label><label class="settingrow">입력 효과음<input type="checkbox" id="hitSound" ${prefs.hitSound ? 'checked' : ''}></label>${keySettings()}<div class="buttonrow"><button id="compat" class="secondary">이벤트 호환성 표</button><button id="settings-ok" class="primary">완료</button></div>`,
  )
  el('difficulty').onchange = (e) => {
    prefs.difficulty = (e.target as HTMLSelectElement).value as Preferences['difficulty']
    savePrefs()
  }
  el('quality').onchange = (e) => {
    prefs.quality = (e.target as HTMLSelectElement).value as Preferences['quality']
    savePrefs()
  }
  for (const k of ['inputOffsetMs', 'visualOffsetMs'] as const)
    el<HTMLInputElement>(k).onchange = () => {
      prefs[k] = Math.max(-500, Math.min(500, Number(el<HTMLInputElement>(k).value) || 0))
      el<HTMLInputElement>(k).value = String(prefs[k])
      savePrefs()
    }
  el<HTMLInputElement>('hitSound').onchange = () => {
    prefs.hitSound = el<HTMLInputElement>('hitSound').checked
    savePrefs()
  }
  el<HTMLSelectElement>('key-mode').onchange = e => {
    prefs.keyMode = (e.target as HTMLSelectElement).value as KeyMode
    activeCapture = false
    savePrefs()
    settings()
  }
  const capture=document.getElementById('capture')
  if(capture)capture.onclick = () => {
    activeCapture = true
    el('capture').textContent = '등록할 키를 누르세요'
  }
  document.querySelectorAll<HTMLButtonElement>('[data-key]').forEach(
    (b) =>
      (b.onclick = () => {
        const keys=prefs.keyMode==='exclude'?prefs.excludedKeys:prefs.keys
        if (prefs.keyMode==='allow' && keys.length < 2) {
          toast('입력 키는 한 개 이상 필요합니다.')
          return
        }
        keys.splice(Number(b.dataset.key), 1)
        savePrefs()
        settings()
      }),
  )
  el('compat').onclick = compat
  el('settings-ok').onclick = dismiss
}
async function action() {
  if (timeline(selected).blockers.length) {
    report(selected)
    return
  }
  try {
    const s = game.view().state
    if (game.active) game.pause()
    else if (s === 'paused') await game.resume()
    else if (s !== 'loading') await game.start()
  } catch (e) {
    toast(String(e))
  }
}
function update(v: PlayView) {
  const tl = timeline(selected)
  const terminal = v.state === 'complete' || v.state === 'failed'
  if (terminal && lastState !== v.state) {
    const r = {
      id: crypto.randomUUID(),
      levelId: selected.id,
      title: selected.title,
      accuracy: v.accuracy,
      maxCombo: v.maxCombo,
      mode: prefs.mode + (v.checkpointUsed ? ' · 체크포인트' : ''),
      time: Date.now(),
      complete: v.state === 'complete',
      progress: v.progress,
    }
    records.push(r)
    void store.put('records', r.id, r).catch(() => toast('플레이 기록을 저장할 수 없습니다.'))
  }
  lastState = v.state
  document.body.classList.toggle('performing', v.state === 'countdown' || v.state === 'playing')
  el('start').innerHTML =
    icon(game.active ? 'pause' : 'play', 15) +
    '<span>' +
    {
      ready: '플레이 시작',
      loading: '음원 준비 중',
      countdown: '일시 정지',
      playing: '일시 정지',
      paused: '계속 플레이',
      failed: '다시 도전',
      complete: '다시 플레이',
    }[v.state] +
    '</span>'
  el<HTMLButtonElement>('start').disabled = v.state === 'loading'
  el('stage-state').textContent = {
    ready: 'STANDBY',
    loading: 'LOADING',
    playing: 'ON AIR',
    paused: 'PAUSED',
    countdown: 'COUNT IN',
    failed: 'MISSED',
    complete: 'COMPLETE',
  }[v.state]
  el('engine-status').textContent = game.active
    ? '엔진 재생 중'
    : v.state === 'loading'
      ? '음원 준비 중'
      : '엔진 준비 완료'
  el('field').classList.toggle('active', v.state !== 'ready')
  el('titleplate').hidden = v.state !== 'ready'
  const overlay = el('stateoverlay')
  overlay.hidden = !terminal && v.state !== 'paused'
  if (!overlay.hidden) {
    const title = { complete: '트랙 클리어', failed: '궤도를 놓쳤어요', paused: '일시 정지' }[
      v.state as 'complete' | 'failed' | 'paused'
    ]
    const mean = ' · 평균 오차 ' + (v.meanErrorMs >= 0 ? '+' : '') + Math.round(v.meanErrorMs) + ' ms'
    const detail =
      v.state === 'paused'
        ? '준비되면 이어서 연주하세요.'
        : (v.state === 'failed' ? v.judgmentIndex + '번째 타일 · ' : '') +
          (v.judgment || 'Perfect') +
          (v.lastErrorMs === null ? '' : ' (' + (v.lastErrorMs > 0 ? '+' : '') + Math.round(v.lastErrorMs) + ' ms)') +
          ' · 정확도 ' +
          v.accuracy.toFixed(1) +
          '% · 최고 ' +
          v.maxCombo +
          '콤보' +
          mean
    overlay.innerHTML =
      '<div class="overlaybox"><h3>' +
      title +
      '</h3><p>' +
      detail +
      '</p><button class="primary" id="again">' +
      (v.state === 'paused' ? '계속 플레이' : '다시 플레이') +
      '</button>' +
      (v.checkpointIndex && terminal
        ? '<button class="secondary" id="checkpoint">체크포인트부터</button>'
        : '') +
      '</div>'
    el('again').onclick = action
    const cp = document.getElementById('checkpoint')
    if (cp)
      cp.onclick = () => {
        void game.fromCheckpoint().catch((e) => toast(String(e)))
      }
  }
  el('accuracy').innerHTML = (v.judgments ? v.accuracy.toFixed(1) : '—') + '<small>%</small>'
  el('combo').innerHTML = v.combo + '<small>×</small>'
  el('tile-count').innerHTML = v.currentIndex + '<small> / ' + (tl.tiles.length - 1) + '</small>'
  el('ms').textContent =
    v.lastErrorMs === null ? '— ms' : (v.lastErrorMs >= 0 ? '+' : '') + Math.round(v.lastErrorMs) + ' ms'
  el('ms').title = '평균 오차 ' + v.meanErrorMs.toFixed(1) + ' ms'
  el('needle').style.left = Math.max(0, Math.min(100, 50 + (v.lastErrorMs || 0) / 3)) + '%'
}
let lastSecond = -1,
  lastPercentage = -1
function frameData(v: PlayView) {
  const sec = Math.max(0, Math.floor(v.time))
  if (sec !== lastSecond) {
    el('elapsed').textContent = formatTime(sec)
    lastSecond = sec
  }
  const pct = Math.max(0, Math.min(100, 100 * v.progress))
  if (lastPercentage !== pct) {
    el('progress').style.width = pct + '%'
    el('progress').parentElement?.setAttribute('aria-valuenow', String(Math.round(pct)))
    lastPercentage = pct
  }
  if (v.state === 'countdown') {
    el('livefeedback').textContent = String(v.countdown || 'GO')
    el('livefeedback').style.opacity = '1'
  } else {
    el('livefeedback').style.opacity = '0'
  }
}
function frame() {
  if (page === 'station' && !document.hidden) {
    const v = game.view()
    renderer.setView(v)
    frameData(v)
  }
  requestAnimationFrame(frame)
}
function showRecords() {
  modal(
    'records',
    '세션 기록',
    records.length
      ? records
          .slice()
          .reverse()
          .slice(0, 60)
          .map(
            (r) =>
              `<div class="record"><strong>${esc(r.title)} · ${r.complete ? '클리어' : Math.round(r.progress * 100) + '% 진행'}</strong><span>${r.mode.startsWith('practice') ? '연습' : '기본'}${r.mode.includes('체크포인트') ? ' · 체크포인트' : ''} · 정확도 ${r.accuracy.toFixed(1)}% · 최고 ${r.maxCombo}콤보 · ${esc(new Date(r.time).toLocaleString('ko'))}</span></div>`,
          )
          .join('')
      : '<p>트랙을 플레이하면 진행률과 판정 기록이 여기에 저장됩니다.</p>',
  )
}
interface Entry {
  path: string
  blob: Blob
}
let importTicket = 0
async function importFiles(files: Entry[]) {
  if (!files.length) return
  const ticket = ++importTicket
  modal('importing', '채보 분석 중', '<p>이 기기에서 경로와 이벤트, 음원을 확인하고 있습니다.</p>')
  let activeWorker: Worker | undefined
  try {
    const worker = activeWorker = new ImportWorker()
    const { results, timelines, issues } = await new Promise<{
      results: Level[]
      timelines: Timeline[]
      issues: string[]
    }>((resolve, reject) => {
      worker.onmessage = (e) => (e.data.error ? reject(Error(e.data.error)) : resolve(e.data))
      worker.onerror = (e) => reject(Error(e.message || '채보 분석기를 시작할 수 없습니다.'))
      worker.postMessage({ files })
    })
    if (ticket !== importTicket) return
    const saves: Promise<void>[] = []
    for (const [i, l] of results.entries()) {
      cacheTimeline(l, timelines[i])
      saves.push(store.put('levels', l.id, l))
      addLevel(l)
    }
    el<HTMLInputElement>('track-search').value = ''
    list()
    const choose = (level: Level) => {
      navigate('station')
      select(level)
      if (modalKind !== 'report') report(level)
    }
    if (results.length === 1 && !issues.length) choose(results[0])
    else {
      modal(
        'choose',
        '가져온 채보 선택',
        results
          .map(
            (l, i) =>
              '<button class="pick-chart" data-pick="' +
              i +
              '"><strong>' +
              esc(l.title) +
              '</strong><small>' +
              esc(l.chartPath) +
              ' · ' +
              (timeline(l).tiles.length - 1) +
              ' 타일</small></button>',
          )
          .join('') + issues.map((m) => '<p class="warn">' + esc(m) + '</p>').join(''),
      )
      document
        .querySelectorAll<HTMLButtonElement>('[data-pick]')
        .forEach((b) => (b.onclick = () => choose(results[Number(b.dataset.pick)])))
    }
    void Promise.all(saves).catch(() => toast('이 기기에 저장할 수 없어 이번 세션에서만 재생됩니다.'))
  } catch (e) {
    if (ticket === importTicket)
      modal(
        'error',
        '가져오기 실패',
        '<p class="warn">' +
          esc(e instanceof Error ? e.message : e) +
          '</p><div class="buttonrow"><button class="secondary" id="retry-import">파일 다시 선택</button></div>',
      )
    const retry = document.getElementById('retry-import')
    if (retry) retry.onclick = importDialog
  } finally {
    activeWorker?.terminate()
  }
}
function importDialog() {
  modal(
    'import',
    '커스텀 채보 가져오기',
    `<div class="dropzone">${icon('upload', 28)}<h3>채보와 음원을 여기에 놓으세요</h3><p>.adofai, ZIP, 폴더를 이 기기에서 엽니다.</p><div class="buttonrow"><button class="primary" id="file-pick">파일 선택</button><button class="secondary" id="folder-pick">${icon('folder', 15)}폴더 선택</button></div></div><div class="buttonrow"><button id="import-compat" class="textbutton">이벤트 호환성 표</button></div><input id="files" type="file" multiple hidden accept=".adofai,.json,.zip,audio/*,image/*"><input id="folders" type="file" multiple webkitdirectory hidden>`,
  )
  el('import-compat').onclick = compat
  for (const [id, button] of [
    ['files', 'file-pick'],
    ['folders', 'folder-pick'],
  ]) {
    const inp = el<HTMLInputElement>(id)
    el(button).onclick = () => inp.click()
    inp.onchange = () =>
      void importFiles(
        Array.from(inp.files || [], (f) => ({ path: f.webkitRelativePath || f.name, blob: f })),
      )
  }
}
async function dropped(e: DragEvent) {
  e.preventDefault()
  const items = Array.from(e.dataTransfer?.items || []),
    fallback = Array.from(e.dataTransfer?.files || [])
  const entries = items.map((i) => i.webkitGetAsEntry?.()).filter((x): x is FileSystemEntry => !!x)
  async function walk(entry: FileSystemEntry): Promise<Entry[]> {
    if (entry.isFile) {
      const file = await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej))
      return [{ path: entry.fullPath.replace(/^\//, ''), blob: file }]
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader()
    const all: FileSystemEntry[] = []
    while (true) {
      const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej))
      if (!batch.length) break
      all.push(...batch)
    }
    return (await Promise.all(all.map(walk))).flat()
  }
  try {
    await importFiles(
      entries.length
        ? (await Promise.all(entries.map(walk))).flat()
        : fallback.map((f) => ({ path: f.name, blob: f })),
    )
  } catch (err) {
    toast(String(err))
  }
}
document.addEventListener('dragover', (e) => {
  if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
})
document.addEventListener('drop', (e) => {
  if (e.dataTransfer?.types.includes('Files')) void dropped(e)
})
el('home').onclick = () => navigate('station')
document
  .querySelectorAll<HTMLButtonElement>('[data-page]')
  .forEach((b) => (b.onclick = () => navigate(b.dataset.page!)))
el('start').onclick = action
el('restart').onclick = () => {
  if (timeline(selected).blockers.length) {
    report(selected)
    return
  }
  void game.restart().catch((e) => toast(String(e)))
}
el('settings').onclick = settings
el('records').onclick = showRecords
el('import-open').onclick = importDialog
el('library-import').onclick = importDialog
el('mode-help').onclick = () =>
  modal(
    'help',
    '플레이 모드',
    '<p><b>기본 모드</b>는 박자를 놓치면 멈춥니다. 체크포인트가 있으면 그 지점에서 다시 시작할 수 있습니다.</p><br><p><b>연습 모드</b>는 실수한 타일을 기록하고 다음 박자로 넘어갑니다.</p>',
  )
el('expand').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await el('stage-card').requestFullscreen()
  } catch {
    toast('이 브라우저에서 전체 화면을 열 수 없습니다.')
  }
}
el('mute').onclick = () => {
  if (prefs.volume) {
    oldVolume = prefs.volume
    prefs.volume = 0
  } else prefs.volume = oldVolume || 0.65
  savePrefs()
}
el<HTMLInputElement>('volume').oninput = () => {
  prefs.volume = Number(el<HTMLInputElement>('volume').value) / 100
  savePrefs()
}
el('speed').onclick = () => {
  const speeds = [0.5, 0.75, 1, 1.25, 1.5, 2]
  prefs.speed = speeds[(speeds.indexOf(prefs.speed) + 1) % speeds.length]
  savePrefs()
}
document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach(
  (b) =>
    (b.onclick = () => {
      if (prefs.mode === b.dataset.mode) return
      game.stop()
      prefs.mode = b.dataset.mode as Preferences['mode']
      savePrefs()
    }),
)
window.addEventListener(
  'keydown',
  (e) => {
    if (dialog.open) {
      if (activeCapture && modalKind === 'settings') {
        e.preventDefault()
        e.stopImmediatePropagation()
        if (e.code === 'Escape') {
          activeCapture = false
          settings()
          return
        }
        if (e.repeat) return
        if (gameplayStroke(e)) {
          const keys=prefs.keyMode==='exclude'?prefs.excludedKeys:prefs.keys
          if (!keys.includes(e.code)) keys.push(e.code)
          activeCapture = false
          savePrefs()
          settings()
        } else toast('다른 키를 선택하세요.')
      }
      return
    }
    if (
      page !== 'station' ||
      e.repeat ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.target instanceof HTMLInputElement
    )
      return
    if (e.code === 'Escape' && (game.active || game.view().state === 'paused')) {
      e.preventDefault()
      void action()
    } else if (e.code === 'KeyR' && !game.active && ['paused','failed','complete'].includes(game.view().state)) {
      e.preventDefault()
      el('restart').click()
    }
  },
  true,
)
game.bindInput(el('field'))
game.onchange = update
pref()
select(selected)
requestAnimationFrame(frame)
void store
  .load()
  .then((data) => {
    prefs = { ...data.prefs, keys: [...data.prefs.keys] }
    data.levels.forEach(addLevel)
    records.push(...data.records.sort((a, b) => a.time - b.time))
    pref()
    list()
  })
  .catch(() => toast('이 브라우저에서는 기록 저장을 사용할 수 없습니다.'))
