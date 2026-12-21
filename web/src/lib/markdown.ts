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

export type MdBlock =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'para'; text: string }
  | { kind: 'list'; items: string[] }
  | { kind: 'table'; head: string[]; rows: string[][] }

const cells = (l: string): string[] =>
  l
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => c.trim())

/**
 * Splits a small Markdown document into headings, paragraphs, bullet lists and
 * pipe tables (enough for docs/method.md). Inline spans are left for inlineSpans.
 */
export function parseBlocks(md: string): MdBlock[] {
  const lines = md.split(/\r?\n/)
  const out: MdBlock[] = []
  let para: string[] = []
  const flush = () => {
    if (para.length) out.push({ kind: 'para', text: para.join(' ') })
    para = []
  }
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    const h = /^(#{1,6})\s+(.*)$/.exec(l)
    if (h) {
      flush()
      out.push({ kind: 'heading', level: h[1].length, text: h[2].trim() })
      continue
    }
    if (!l.trim()) {
      flush()
      continue
    }
    const b = /^\s*[-*+]\s+(.*)$/.exec(l)
    if (b) {
      flush()
      const last = out[out.length - 1]
      if (last?.kind === 'list' && (lines[i - 1] ?? '').trim()) last.items.push(b[1].trim())
      else out.push({ kind: 'list', items: [b[1].trim()] })
      continue
    }
    if (/^\s*\|/.test(l)) {
      flush()
      const sep = lines[i + 1] ?? ''
      if (/^\s*\|?\s*:?-{2,}/.test(sep)) {
        const head = cells(l)
        const rows: string[][] = []
        i += 2
        while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(cells(lines[i++]))
        i--
        out.push({ kind: 'table', head, rows })
        continue
      }
    }
    const last = out[out.length - 1]
    if (!para.length && last?.kind === 'list' && /^\s{2,}\S/.test(l)) {
      last.items[last.items.length - 1] += ` ${l.trim()}`
      continue
    }
    para.push(l.trim())
  }
  flush()
  return out
}
