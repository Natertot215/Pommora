import { isBlank, type BlockSpan } from './detect'
import { diffAsSingleReplace, lineOffsetsOf, quotePrefix, type TextEdit } from './markdownCode'

/** Where a block lands, and its lines there where the landing rewrites them. */
interface Slot {
  at: number
  lines?: string[]
}

const blankBody = (line: string): boolean => isBlank(line.slice(quotePrefix(line).length))

/** A block stands apart, `fenced`, so a blank line seats it at the slot and heals the hole it leaves. An item drops straight into the lines at its slot, and only an item that was its whole list takes a blank with it. The move comes back as the cut and the insertion, in the original document's offsets. */
export function moveRange(
  doc: string,
  range: BlockSpan,
  slot: Slot,
  fenced: boolean,
): TextEdit[] | null {
  const trailingNL = doc.endsWith('\n')
  const lines = doc.split('\n')
  if (trailingNL) lines.pop()
  const starts = lineOffsetsOf(lines)
  const blankAt = (i: number): boolean => i >= 0 && i < lines.length && blankBody(lines[i])
  const edgeAt = (i: number): boolean => i < 0 || i >= lines.length || blankAt(i)

  const bStart = starts.indexOf(range.from)
  let bEnd = bStart
  while (bEnd + 1 < lines.length && starts[bEnd + 1] <= range.to) bEnd++

  let tLine = slot.at >= doc.length ? lines.length : starts.indexOf(slot.at)
  while (fenced && blankAt(tLine)) tLine++
  if (tLine >= bStart && tLine <= bEnd + 1) return null

  const blockLines = slot.lines ?? lines.slice(bStart, bEnd + 1)
  const heals = fenced || (edgeAt(bStart - 1) && edgeAt(bEnd + 1))
  let cutStart = bStart
  let cutEnd = bEnd
  if (heals && blankAt(bEnd + 1)) cutEnd = bEnd + 1
  else if (heals && blankAt(bStart - 1)) cutStart = bStart - 1

  const out: (number | string)[] = []
  const textOf = (o: number | string): string => (typeof o === 'number' ? lines[o] : o)
  const sep = (wanted: boolean): void => {
    if (wanted && out.length && !blankBody(textOf(out[out.length - 1]))) out.push('')
  }
  for (let i = 0; i < lines.length; i++) {
    if (i === tLine) {
      sep(fenced)
      out.push(...blockLines)
      if (fenced) out.push('')
    }
    if (i < cutStart || i > cutEnd) {
      if (i === cutEnd + 1) sep(heals && i !== tLine)
      out.push(i)
    }
  }
  if (tLine === lines.length) {
    sep(fenced)
    out.push(...blockLines)
  }

  const moved = out.map(textOf).join('\n') + (trailingNL ? '\n' : '')
  if (moved === doc) return null
  const changes: TextEdit[] = []
  let a = 0
  let b = 0
  const gap = (toA: number, toB: number): void => {
    for (const c of diffAsSingleReplace(doc.slice(a, toA), moved.slice(b, toB)))
      changes.push({ from: a + c.from, to: a + c.to, insert: c.insert })
  }
  let at = 0
  out.forEach((o, n) => {
    if (typeof o === 'number') {
      if (out[n - 1] !== o - 1) gap(starts[o], at)
      if (out[n + 1] !== o + 1) {
        a = starts[o] + lines[o].length
        b = at + lines[o].length
      }
    }
    at += textOf(o).length + 1
  })
  gap(doc.length, moved.length)
  return changes
}
