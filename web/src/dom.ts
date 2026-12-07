export function el<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T
}
export function escapeHtml(value: unknown) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  )
}

export function toast(message: string) {
  const t = el('toast')
  t.textContent = message
  t.hidden = false
  clearTimeout(timer)
  timer = window.setTimeout(() => {
    t.hidden = true
  }, 3400)
}
let timer = 0
