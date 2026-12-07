const paths: Record<string, string> = {
  play: '<path fill="currentColor" stroke="none" d="M6 3.5 21 12 6 20.5z"/>',
  pause: '<path d="M8 5v14m8-14v14" stroke-width="4"/>',
  station: '<rect x="3" y="4" width="18" height="14" rx="3"/><path d="m9 21 6 0M7 12h2l2-5 2 8 2-4h2"/>',
  library: '<path d="M4 5v15m5-15v15m5-15v15m3-15 4 15"/>',
  edit: '<path d="m4 16 12-12 4 4L8 20l-5 1zM13 7l4 4"/>',
  settings:
    '<path d="M5 4v5m0 4v7m7-16v10m0 4v2m7-16v2m0 4v10"/><path d="M2 10h6m1 5h6m1-8h6" stroke-width="3"/>',
  sound: '<path d="M3 9h4l5-4v14l-5-4H3zM16 8q4 4 0 8m3-11q7 7 0 14"/>',
  mute: '<path d="M3 9h4l5-4v14l-5-4H3zM16 9l5 6m0-6-5 6"/>',
  full: '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/>',
  restart: '<path d="M4 11a8 8 0 1 1 2 7M4 4v7h7"/>',
  upload: '<path d="M12 15V3m-5 5 5-5 5 5M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/>',
  folder: '<path d="M2 7V5h7l2 3h10v12H2z"/>',
  audio: '<path d="M2 10v4m4-7v10m4-14v18m4-16v14m4-11v8m4-6v4"/>',
  beat: '<path d="M2 12h5l3-8 4 16 3-8h5"/>',
  disc: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2"/><path d="M6 12a6 6 0 0 1 6-6"/>',
  key: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h1m3 0h1m3 0h1m3 0h.1M6 13h1m3 1h7"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  tile: '<path d="m12 3 9 6-9 6-9-6zM3 14l9 6 9-6"/>',
  close: '<path d="m5 5 14 14m0-14L5 19"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v1"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  target:
    '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 1v4m0 14v4M1 12h4m14 0h4"/>',
  history: '<path d="M3 12a9 9 0 1 1 3 6M3 5v7h6m3-6v6l5 2"/>',
  plus: '<path d="M12 4v16M4 12h16"/>',
  download: '<path d="M12 3v13m-5-5 5 5 5-5M3 17v4h18v-4"/>',
  music:
    '<path d="M9 17V5l11-2v12M9 8l11-2"/><ellipse cx="6" cy="18" rx="3" ry="2"/><ellipse cx="17" cy="16" rx="3" ry="2"/>',
}
export const icon = (name: string, size = 18) =>
  '<svg aria-hidden="true" width="' +
  size +
  '" height="' +
  size +
  '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
  (paths[name] || '') +
  '</svg>'
export const brand =
  '<span class="brand-mark"><i></i><i></i></span><span class="wordmark">DUOTONE</span>'
