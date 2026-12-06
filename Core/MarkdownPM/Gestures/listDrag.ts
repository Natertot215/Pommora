import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { type BlockSpan, MAX_NESTING_LEVEL } from '../Engine/detect'
import { docScan } from '../docCache'
import { markerIn } from '../Engine/docScan'
import { forEachLine, shadeField, type Boundary } from './dragChrome'
import { beginRelocateDrag, editorGestureCleanup } from './editorGesture'
import { glyphAt, lineElementAt, textColumn } from '../lineDom'
import { isSecondaryClick } from '@pommora/uix/Interactions/chords'
import { carriedDepth, subBlockAt, checkboxToggleChange, dropItem } from '../Engine/listModel'

interface Drop {
  left: number
  right: number
  near: number
}

// The page wrap boundary, except inside a box, where it is that line's own content-box right — read from the rendered element so the callout's CSS padding owns the width.
function lineRightEdge(view: EditorView, from: number, fallback: number): number {
  const n = lineElementAt(view, from)
  if (!n || (!n.classList.contains('md-callout') && !n.classList.contains('md-blockquote')))
    return fallback
  const cs = getComputedStyle(n)
  return (
    n.getBoundingClientRect().right -
    parseFloat(cs.paddingRight || '0') -
    parseFloat(cs.borderRightWidth || '0')
  )
}

// Each item offers two insertion boundaries, its top and the end of the block it carries, so a paragraph between two bullets splits to the nearer edge and nothing an item carries is split from it. An item too deep for what the dragged one carries offers none, as Tab holds there. Where a group's end meets its parent's, the slot drawn further right wins, so a drop under a last child stays a child.
function collectBoundaries(view: EditorView, block: BlockSpan): Boundary<Drop>[] {
  const doc = view.state.doc
  const gutterRight = textColumn(view).right
  const scan = docScan(view.state)
  const out: Boundary<Drop>[] = []
  const head = doc.lineAt(block.from).number - 1
  const region = scan.fences[head]?.from
  const room = MAX_NESTING_LEVEL - carriedDepth(scan, head)
  for (const { from, to } of view.visibleRanges) {
    forEachLine(doc, from, to, (line) => {
      const k = line.number - 1
      const lm = markerIn(scan, k, region)
      if (lm === null || lm.level > room) return
      if (line.from >= block.from && line.from <= block.to) return
      const cTop = view.coordsAtPos(line.from)
      if (!cTop) return
      const slot = {
        left: (view.coordsAtPos(line.from + lm.markerStart) ?? cTop).left,
        right: lineRightEdge(view, line.from, gutterRight),
        near: k,
      }
      out.push({ at: line.from, y: cTop.top, slot })
      const end = subBlockAt(scan, line.from).to
      const cEnd = view.coordsAtPos(end)
      if (cEnd) out.push({ at: end < doc.length ? end + 1 : doc.length, y: cEnd.bottom, slot })
    })
  }
  return out.sort((a, b) => b.slot.left - a.slot.left)
}

function clickAction(view: EditorView, pos: number): void {
  const toggle = checkboxToggleChange(docScan(view.state), pos)
  if (toggle) {
    view.dispatch({ changes: toggle, userEvent: 'input' })
    return
  }
  view.dispatch({ selection: { anchor: pos }, userEvent: 'select.pointer' })
  view.focus()
}

export const listDragExtension: Extension = [
  shadeField,
  editorGestureCleanup,
  EditorView.domEventHandlers({
    // A glyph owns every press on it: a primary press is the drag below, and a secondary one, a right press or a Mac Ctrl-click, only opens the type menu. Neither seats the caret or starts CM's text-selection drag.
    mousedown(e) {
      if ((e.button !== 0 && e.button !== 2) || !glyphAt(e)) return false
      e.preventDefault()
      return true
    },
    pointerdown(e, view) {
      if (e.button !== 0 || isSecondaryClick(e)) return false
      const glyph = glyphAt(e)
      if (!glyph) return false
      const pos = view.posAtDOM(glyph)
      const block = subBlockAt(docScan(view.state), pos)

      e.preventDefault()

      beginRelocateDrag(view, e, block, {
        measure: () => collectBoundaries(view, block),
        lineFor: ({ at, y, slot }) =>
          at >= block.from && at <= block.to + 1
            ? null
            : { left: slot.left, top: y, width: slot.right - slot.left },
        commit: ({ at, slot }) => dropItem(docScan(view.state), pos, at, slot.near),
        onTap: () => clickAction(view, pos),
      })
      return true
    },
  }),
]
