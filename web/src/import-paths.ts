// ZIP entries without the UTF-8 flag arrive as byte-valued strings from fflate.
// Compare decoded alternatives to the name in the chart before choosing a file.
export function archiveAliases(name: string): string[] {
  if (!/[\x80-\xff]/.test(name) || [...name].some((c) => c.charCodeAt(0) > 255)) return []
  const bytes = Uint8Array.from(name, (c) => c.charCodeAt(0))
  const alternatives = new Set<string>()
  for (const encoding of ['utf-8', 'euc-kr', 'shift_jis', 'gb18030']) {
    try {
      alternatives.add(new TextDecoder(encoding, { fatal: true }).decode(bytes))
    } catch {
      /* Try the next legacy encoding. */
    }
  }
  alternatives.delete(name)
  return [...alternatives]
}
export function normalizedPath(name: string) {
  const parts: string[] = []
  for (const piece of name.replaceAll('\\', '/').normalize('NFC').split('/')) {
    if (piece === '..') parts.pop()
    else if (piece && piece !== '.') parts.push(piece)
  }
  return parts.join('/').toLowerCase()
}
export function plainTitle(value: unknown) {
  return String(value ?? '')
    .replace(/<\/?(?:color|size|alpha|b|i|u|s|sup|sub|mark|font)(?:=[^<>]*)?>/gi, '')
    .trim()
}
