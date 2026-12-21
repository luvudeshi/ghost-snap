/**
 * Minimal Markdown helpers for pulling a bullet list out of a document section
 * (used to show docs/method.md's "What this does not claim" list verbatim).
 */

/** Bullets under the heading whose text matches `heading` (case-insensitive), up to the next heading. */
export function sectionBullets(md: string, heading: string): string[] {
  const lines = md.split(/\r?\n/)
  const want = heading.trim().toLowerCase()
  const start = lines.findIndex((l) => /^#{1,6}\s/.test(l) && l.replace(/^#+\s*/, '').trim().toLowerCase() === want)
  if (start < 0) return []
  const out: string[] = []
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i]
    if (/^#{1,6}\s/.test(l)) break
    const m = /^\s*[-*+]\s+(.*)$/.exec(l)
    if (m) out.push(m[1].trim())
    else if (out.length && /^\s{2,}\S/.test(l)) out[out.length - 1] += ` ${l.trim()}`
  }
  return out
}

export type InlineSpan = { text: string; em?: boolean; strong?: boolean; code?: boolean }

/** Splits **strong**, *em* / _em_ and `code` spans; everything else is plain text. */
export function inlineSpans(s: string): InlineSpan[] {
  const out: InlineSpan[] = []
  const re = /\*\*([^*]+)\*\*|\*([^*]+)\*|_([^_]+)_|`([^`]+)`/g
  let last = 0
  for (let m = re.exec(s); m; m = re.exec(s)) {
    if (m.index > last) out.push({ text: s.slice(last, m.index) })
    if (m[1] !== undefined) out.push({ text: m[1], strong: true })
    else if (m[4] !== undefined) out.push({ text: m[4], code: true })
    else out.push({ text: m[2] ?? m[3], em: true })
    last = m.index + m[0].length
  }
  if (last < s.length) out.push({ text: s.slice(last) })
  return out
}
