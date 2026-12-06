import {
  fenceBodyStart,
  indentColumns,
  indentRun,
  isSequenced,
  ordinalOf,
  ordinalText,
  type BlockSpan,
  type ListMarker,
  type SequencedMarker,
} from './detect'
import { moveRange } from './blockMove'
import {
  lineEndOf,
  lineIndexAt,
  quoteDepthOf,
  quotePrefixWidth,
  type TextEdit,
} from './markdownCode'
import { type DocScan, fenceDelimiter, markerIn, sealedBlock } from './docScan'

/** Shared by the extension's click handler so press-to-drag never flips the box. */
export function checkboxToggleChange(scan: DocScan, pos: number): TextEdit | null {
  const k = lineIndexAt(scan, pos)
  const lm = scan.markers[k]
  if (lm?.kind !== 'checkbox') return null
  const ls = scan.lineStarts[k]
  return { from: ls + lm.boxStart, to: ls + lm.markerEnd, insert: lm.checked ? '[ ]' : '[x]' }
}

function openerOf(scan: DocScan, k: number): number {
  const block = sealedBlock(scan, k)
  return block === undefined ? k : lineIndexAt(scan, block.from)
}

/** Whether a line at quote depth `depth` or deeper that isn't an item there continues a list at that depth: a wrapped item's body, indented past the list's prefix, does, and a blank line ends the list. */
const continuesList = (line: string, depth: number): boolean =>
  /^[ \t]+\S/.test(line.slice(quotePrefixWidth(line, depth)))

/** Whether line `k`, read from outside any block it sits in, rides the item above it in a list at quote depth `depth`. */
export const ridesList = (scan: DocScan, k: number, depth: number): boolean =>
  continuesList(scan.lines[openerOf(scan, k)], depth)

type ListRole = 'sibling' | 'nested' | 'ends'

function rolesAgainst(
  scan: DocScan,
  i: number,
  level = scan.markers[i]!.level,
): (k: number) => ListRole {
  const depth = quoteDepthOf(scan.lines[i])
  const block = scan.fences[i]
  return (line) => {
    if (block !== undefined && scan.fences[line]?.role !== 'content') return 'ends'
    const k = block === undefined ? openerOf(scan, line) : line
    const own = quoteDepthOf(scan.lines[k])
    const lm = scan.markers[k]
    if (own < depth) return 'ends'
    if (own === depth && lm !== null)
      return lm.level === level ? 'sibling' : lm.level > level ? 'nested' : 'ends'
    const rides =
      block === undefined
        ? ridesList(scan, line, depth)
        : continuesList(scan.lines[k].slice(fenceBodyStart(scan.lines[k], block)), 0)
    return rides ? 'nested' : 'ends'
  }
}

/** The items a list draws at line `i`'s depth under its parent, in order, and the last line the group's nesting reaches. Depth is quote depth and level, whatever whitespace indents a line, and a `level` reads the list the line would stand in there. */
export function siblingsAt(
  scan: DocScan,
  i: number,
  level?: number,
): { items: number[]; last: number } {
  const role = rolesAgainst(scan, i, level)
  const above: number[] = []
  for (let k = i - 1; k >= 0; k--) {
    const r = role(k)
    if (r === 'ends') break
    if (r === 'sibling') above.push(k)
  }
  const items = [...above.reverse(), i]
  let last = i
  for (let k = i + 1; k < scan.lines.length; k++) {
    const r = role(k)
    if (r === 'ends') break
    if (r === 'sibling') items.push(k)
    last = k
  }
  return { items, last }
}

/** The item line `i` stands beside at `level`: the sibling above it, else, stepping out, the one below; nesting, the one below is `i`'s own child. */
export function siblingBeside(scan: DocScan, i: number, level: number): number | undefined {
  const { items } = siblingsAt(scan, i, level)
  const n = items.indexOf(i)
  return items[n - 1] ?? (level < scan.markers[i]!.level ? items[n + 1] : undefined)
}

/** The marker Enter writes below `line`'s item: its own as written, a task's box emptied. The renumber filter counts a sequenced one. */
export const continuedMarker = (line: string, lm: ListMarker): string =>
  lm.kind === 'checkbox'
    ? `${line.slice(lm.markerStart, lm.boxStart)}[ ] `
    : `${line.slice(lm.markerStart, lm.markerEnd)} `

/** The marker line `i`'s item takes as a sibling of line `near`'s: the one Enter writes below `near` where their types differ, and null where it keeps its own. */
export function joinedMarker(scan: DocScan, i: number, near: number): string | null {
  const lm = scan.markers[near]!
  return lm.kind === scan.markers[i]!.kind ? null : continuedMarker(scan.lines[near], lm)
}

/** `to` is the last line's end, EXCLUSIVE of the trailing newline. The move logic reads only these two offsets, so it is block-type-blind. */
export function subBlockAt(scan: DocScan, pos: number): BlockSpan {
  const first = lineIndexAt(scan, pos)
  const role = rolesAgainst(scan, first)
  let last = first
  while (last + 1 < scan.lines.length && role(last + 1) === 'nested') last++
  return { from: scan.lineStarts[first], to: lineEndOf(scan, last) }
}

/** The run standing for item `k`'s indent in each line nesting under it: past the item's quote, the run as wide in columns as the item's own, whatever mix of tabs and spaces spells it. */
export function carriedLeads(
  scan: DocScan,
  k: number,
): { line: number; from: number; to: number }[] {
  const head = scan.lines[k]
  const depth = quoteDepthOf(head)
  const width = indentColumns(
    head.slice(quotePrefixWidth(head, depth), scan.markers[k]!.markerStart),
  )
  const last = lineIndexAt(scan, subBlockAt(scan, scan.lineStarts[k]).to)
  return Array.from({ length: last - k }, (_, n) => {
    const line = k + 1 + n
    const from = quotePrefixWidth(scan.lines[line], depth)
    return { line, from, to: indentRun(scan.lines[line], from, width) }
  })
}

/** How many levels the deepest item nesting under item `k` stands below it, which a move to another level leaves room for under the cap. */
export function carriedDepth(scan: DocScan, k: number): number {
  const own = scan.markers[k]!.level
  const last = lineIndexAt(scan, subBlockAt(scan, scan.lineStarts[k]).to)
  let deepest = own
  for (let i = k + 1; i <= last; i++)
    deepest = Math.max(deepest, markerIn(scan, i, scan.fences[k]?.from)?.level ?? 0)
  return deepest - own
}

/** The drop at `at` of the item at `pos` as a sibling of line `near`'s: the item takes `near`'s lead, quote included, for its own in every line it carries, and the marker of the list it joins, read from the sibling above the drop before the one below. */
export function dropItem(scan: DocScan, pos: number, at: number, near: number): TextEdit[] | null {
  const head = lineIndexAt(scan, pos)
  const line = scan.lines[head]
  const { markerStart, contentStart } = scan.markers[head]!
  const { items } = siblingsAt(scan, near)
  const above = at > scan.lineStarts[near] ? near : (items[items.indexOf(near) - 1] ?? near)
  const marker = joinedMarker(scan, head, above) ?? line.slice(markerStart, contentStart)
  const lead = scan.lines[near].slice(0, scan.markers[near]!.markerStart)
  const lines = [
    lead + marker + line.slice(contentStart),
    ...carriedLeads(scan, head).map((c) => lead + scan.lines[c.line].slice(c.to)),
  ]
  return moveRange(scan.text, subBlockAt(scan, pos), { at, lines }, false)
}

export function ownersOf(
  scan: DocScan,
  k: number,
  region: number | undefined,
): { k: number; end: number }[] {
  const owners: { k: number; end: number }[] = []
  for (let j = k; j >= 0; j--) {
    const lm = markerIn(scan, j, region)
    if (lm === null) continue
    const end = subBlockAt(scan, scan.lineStarts[j]).to
    if (end >= scan.lineStarts[k]) owners.push({ k: j, end })
    if (lm.level === 0 && quoteDepthOf(scan.lines[j]) === 0) break
  }
  return owners
}

type Row = { k: number; lm: SequencedMarker }

/** The runs of the list line `i` belongs to, read from `i`, each line of that list marked in `seen`. A shallower item closes the runs beneath it, and an item of another kind closes its own level's. */
function runsAround(scan: DocScan, i: number, seen = new Set<number>()): Row[][] {
  const role = rolesAgainst(scan, i, 0)
  const runs: Row[][] = []
  if (role(i) === 'ends') return runs
  const depth = quoteDepthOf(scan.lines[i])
  let first = i
  while (first > 0 && role(first - 1) !== 'ends') first--
  const region = scan.fences[i]?.from
  const open: (Row[] | undefined)[] = []
  for (let k = first; k < scan.lines.length && role(k) !== 'ends'; k++) {
    if (quoteDepthOf(scan.lines[k]) !== depth) continue
    seen.add(k)
    const lm = markerIn(scan, k, region)
    if (lm === null) continue
    open.length = lm.level + 1
    const run = open[lm.level]
    if (!isSequenced(lm)) open[lm.level] = undefined
    else if (run?.[0].lm.kind === lm.kind) run.push({ k, lm })
    else {
      open[lm.level] = [{ k, lm }]
      runs.push(open[lm.level]!)
    }
  }
  return runs
}

type Hold = { k: number; lm: SequencedMarker | null }

/** Recounts every run of each list holding a position in `at`: a nested run from 1, and any other from its first item, or, for a run a hold names, from the marker the hold carries, or not at all where it carries none. A position on a fence's delimiter reads from outside its block. */
export function renumberRuns(
  scan: DocScan,
  at: readonly number[],
  held: readonly Hold[] = [],
): TextEdit[] {
  const seen = new Set<number>()
  return at.flatMap((p) => {
    let i = lineIndexAt(scan, p)
    while (fenceDelimiter(scan, i) && openerOf(scan, i) > 0) i = openerOf(scan, i) - 1
    if (seen.has(i)) return []
    return runsAround(scan, i, seen).flatMap((rows) => {
      const hold = held.find((h) => rows.some(({ k }) => k === h.k))
      return hold?.lm === null ? [] : renumberRun(scan, rows, hold?.lm)
    })
  })
}

function renumberRun(scan: DocScan, rows: readonly Row[], held?: SequencedMarker): TextEdit[] {
  const head = rows[0].lm
  const start = head.level > 0 ? 1 : ordinalOf(held?.kind === head.kind ? held : head)
  const changes: TextEdit[] = []
  rows.forEach(({ k, lm: { markerStart, ordinal } }, n) => {
    const from = scan.lineStarts[k] + markerStart
    const want = ordinalText(head.kind, start + n)
    if (ordinal !== want) changes.push({ from, to: from + ordinal.length, insert: want })
  })
  return changes
}

const runHolding = (scan: DocScan, k: number): Row[] | undefined =>
  runsAround(scan, k).find((rows) => rows.some((row) => row.k === k))

/** A move permutes the runs it lands in, so none can be read for its start afterward: each run a move's insertion lands in counts from the start of the run that held, before the move, its first line the move didn't bring, mapped back by `back`. A run a move brought whole stays as written, and a run a move leaves counts from the item now first, as a deletion does. */
export function moveHolds(
  was: DocScan,
  scan: DocScan,
  landings: readonly { from: number; to: number }[],
  back: (pos: number) => number,
): Hold[] {
  const brought = (k: number): boolean =>
    landings.some(({ from, to }) => scan.lineStarts[k] >= from && scan.lineStarts[k] < to)
  return landings.flatMap(({ from, to }): Hold[] => {
    const line = lineIndexAt(scan, from)
    const k = scan.lineStarts[line] < from && scan.lineStarts[line + 1] < to ? line + 1 : line
    const rows = runHolding(scan, k)
    if (!rows) return []
    const kept = rows.find((row) => !brought(row.k))
    if (!kept) return [{ k: rows[0].k, lm: null }]
    const source = runHolding(was, lineIndexAt(was, back(scan.lineStarts[kept.k])))
    return source ? [{ k: rows[0].k, lm: source[0].lm }] : []
  })
}
