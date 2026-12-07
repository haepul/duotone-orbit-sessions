import { drawFlatTile, type Point } from './track-geometry'
import { drawField, planetColors } from './stage-art'
import { parseChart, compileChart, samplePlanets, type Chart } from './chart'
import { type Level } from './levels'
import { el, escapeHtml as esc, toast } from './dom'
import { icon } from './icons'
const blank = () =>
  parseChart(
    '{"angleData":[0,0,45,0],"settings":{"version":13,"song":"My Orbit","artist":"Local Studio","bpm":110,"offset":0,"countdownTicks":4},"actions":[],"decorations":[]}',
  )
export class LevelEditor {
  private chart: Chart = blank()
  private asset?: Level
  private id = crypto.randomUUID() as string
  private mounted = false
  constructor(
    private save: (l: Level, play: boolean) => Promise<void>,
    private selected: () => Level,
  ) {}
  open() {
    if (this.mounted) {
      this.preview()
      return
    }
    this.mounted = true
    el('editor-root').innerHTML =
      `<div class="edit-grid"><div class="edit-card"><h2>타일 경로</h2><canvas id="edit-map" aria-label="채보 경로 미리보기"></canvas><span class="editor-info" id="edit-info"></span><div class="edit-directions">${[0, 30, 45, 60, 90, 135, 180, 225, 270, 315, 999].map((a) => '<button class="secondary" data-angle="' + a + '">' + (a === 999 ? '중간 회전' : a + '°') + '</button>').join('')}</div><div class="buttonrow"><label>임의 각도 <input type="number" id="custom-angle" value="15" step="any"></label><button class="secondary" id="add-angle">타일 추가</button><button class="secondary" id="undo-angle">마지막 타일 삭제</button></div><div class="buttonrow"><button id="copy-selected" class="secondary">${icon('disc', 15)}선택 트랙 복사</button><button class="secondary" id="reset-editor">${icon('plus', 15)}새 채보</button></div></div><div class="edit-card"><h2>곡 설정</h2><label class="settingrow">곡 제목<input id="edit-name" maxlength="120"></label><label class="settingrow">BPM<input id="edit-bpm" type="number" min="1" max="10000" step="any"></label><label class="settingrow">곡 오프셋 (ms)<input id="edit-offset" type="number" step="1"></label><label class="settingrow">음원 파일<input id="edit-audio" type="file" accept="audio/*" style="max-width:65%"></label><div id="edit-audio-name" class="editor-info"></div><details style="margin-top:16px"><summary>채보 JSON 편집</summary><textarea id="edit-json" aria-label="채보 JSON" spellcheck="false"></textarea><button class="secondary" id="apply-json">JSON 적용</button></details><div class="buttonrow"><button class="primary" id="test-chart">${icon('play', 14)}저장 후 플레이</button><button class="secondary" id="save-chart">저장</button><button class="secondary" id="export-chart">${icon('download', 15)}.adofai</button></div></div></div>`
    this.refresh()
    el('editor-root')
      .querySelectorAll<HTMLButtonElement>('[data-angle]')
      .forEach((b) => (b.onclick = () => this.append(Number(b.dataset.angle))))
    el('add-angle').onclick = () => this.append(el<HTMLInputElement>('custom-angle').valueAsNumber)
    el('undo-angle').onclick = () => {
      if (this.chart.angleData.length <= 1) return
      this.chart.angleData.pop()
      this.chart.actions = this.chart.actions.filter((x) => x.floor <= this.chart.angleData.length)
      this.chart.decorations = this.chart.decorations.filter(
        (x) => x.floor <= this.chart.angleData.length,
      )
      this.refresh()
    }
    el('reset-editor').onclick = () => {
      this.chart = blank()
      this.asset = undefined
      this.id = crypto.randomUUID()
      this.refresh()
    }
    el('copy-selected').onclick = () => {
      this.asset = this.selected()
      this.chart = parseChart(this.asset.raw)
      this.chart.settings.song = this.asset.title + ' Edit'
      this.id = crypto.randomUUID()
      this.refresh()
    }
    el('apply-json').onclick = () => {
      try {
        const c = parseChart(el<HTMLTextAreaElement>('edit-json').value)
        compileChart(c)
        this.chart = c
        this.refresh()
        toast('JSON을 적용했습니다.')
      } catch (e) {
        toast(String(e))
      }
    }
    for (const [id, key] of [
      ['edit-name', 'song'],
      ['edit-bpm', 'bpm'],
      ['edit-offset', 'offset'],
    ])
      el<HTMLInputElement>(id).onchange = () => {
        const value = el<HTMLInputElement>(id).value
        this.chart.settings[key] =
          key === 'song'
            ? value.trim() || 'My Orbit'
            : key === 'bpm'
              ? Math.max(1, Math.min(10000, Number(value) || 110))
              : Number(value) || 0
        this.refresh()
      }
    el<HTMLInputElement>('edit-audio').onchange = () => {
      const a = el<HTMLInputElement>('edit-audio').files?.[0]
      if (a) {
        this.asset = { id: this.id, title: '', artist: '', difficulty: '', color: 0, raw: '', audio: a }
        this.chart.settings.songFilename = a.name
        this.refresh()
      }
    }
    for (const [button, play] of [
      ['test-chart', true],
      ['save-chart', false],
    ] as const)
      el(button).onclick = () => {
        void this.save(this.level(), play).catch((e) => toast(String(e)))
      }
    el('export-chart').onclick = () => {
      const a = document.createElement('a'),
        url = URL.createObjectURL(new Blob([this.level().raw], { type: 'application/json' }))
      a.href = url
      a.download =
        String(this.chart.settings.song || 'My Orbit').replace(/[<>:"/\\|?*]/g, '_') + '.adofai'
      a.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 5000)
    }
  }
  private level(): Level {
    return {
      id: this.id,
      title: String(this.chart.settings.song || 'My Orbit'),
      artist: String(this.chart.settings.artist || 'Local Studio'),
      color: 2,
      difficulty: '에디터',
      raw: JSON.stringify(this.chart, null, 2),
      song: this.asset?.song,
      audio: this.asset?.audio,
      images: this.asset?.images,
      sounds: this.asset?.sounds,
    }
  }
  private append(a: number) {
    if (!Number.isFinite(a)) return
    this.chart.angleData.push(a)
    this.refresh()
  }
  private refresh() {
    el<HTMLInputElement>('edit-name').value = this.chart.settings.song || ''
    el<HTMLInputElement>('edit-bpm').value = String(this.chart.settings.bpm ?? 100)
    el<HTMLInputElement>('edit-offset').value = String(this.chart.settings.offset ?? 0)
    el<HTMLTextAreaElement>('edit-json').value = JSON.stringify(this.chart, null, 2)
    el('edit-audio-name').textContent =
      this.chart.settings.songFilename || this.asset?.song || '가이드 비트'
    this.preview()
  }
  private preview() {
    const canvas = el<HTMLCanvasElement>('edit-map')
    if (!canvas) return
    try {
      const t = compileChart(this.chart)
      el('edit-info').innerHTML =
        esc(t.tiles.length - 1 + ' 타일 · ' + t.duration.toFixed(1) + '초') +
        (t.blockers.length ? ' · 호환성 경고' : '')
      const w = (canvas.width = Math.max(300, Math.round(canvas.clientWidth * 1.5))),
        h = (canvas.height = 285),
        g = canvas.getContext('2d')!
      drawField(g, w, h)
      let x1 = Infinity,
        x2 = -Infinity,
        y1 = Infinity,
        y2 = -Infinity
      const planets = samplePlanets(t, 0, (t.tiles[1]?.time ?? 0) * .3)
      for (const q of [...t.tiles, ...planets]) {
        x1 = Math.min(x1, q.x)
        x2 = Math.max(x2, q.x)
        y1 = Math.min(y1, q.y)
        y2 = Math.max(y2, q.y)
      }
      const k = Math.min((w - 60) / Math.max(1, x2 - x1), (h - 60) / Math.max(1, y2 - y1), 68),
        X = (x: number) => (x - (x1 + x2) / 2) * k + w / 2,
        Y = (y: number) => (y - (y1 + y2) / 2) * k + h / 2
      const project = (q: Point) => ({ x: X(q.x), y: Y(q.y) })
      t.tiles.forEach((tile, i) => {
        drawFlatTile(g, t.tiles, i, project, tile.color || '#c8bddb', '#322f3b', Math.min(2, k * .045))
      })
      for (const planet of planets) {
        g.beginPath()
        g.arc(X(planet.x), Y(planet.y), Math.max(1, k * .27), 0, Math.PI * 2)
        g.fillStyle = planetColors[planet.color]
        g.fill()
      }
    } catch (e) {
      el('edit-info').textContent = String(e)
    }
  }
}
