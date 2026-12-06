// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { type EditorView, runScopeHandlers } from '@codemirror/view'
import type { TransactionSpec } from '@codemirror/state'
import { cleanupEditor, mountEditor, stubEditorBridge, typeInto } from '../Testing/editorHarness'
import { docScan } from './docCache'
import { subBlockAt } from './Engine/listModel'
import { moveRange } from './Engine/blockMove'
import { applyEditorAction } from './Menus/menu'

stubEditorBridge()
afterEach(async () => {
  await cleanupEditor()
})

async function press(view: EditorView, key: string, mods: KeyboardEventInit = {}): Promise<void> {
  await act(async () => {
    runScopeHandlers(view, new KeyboardEvent('keydown', { key, ...mods }), 'editor')
  })
}

async function open(doc: string, caret: number): Promise<EditorView> {
  const view = await mountEditor({ initialBody: doc })
  await act(async () => {
    view.focus()
    view.dispatch({ selection: { anchor: caret } })
  })
  return view
}

const CASES = [
  ['a quote', 'intro\n\n> hello\n> world', 'world'],
  ['a nested quote', 'intro\n\n> > deep\n> > line', 'line'],
  ['a callout body', 'intro\n\n> [!note] Head\n> body', 'body'],
  ['a quoted fence', 'intro\n\n> ```\n> code\n> ```', 'code'],
  ['a list-indented fence', '- item\n  ```\n  code\n  ```', 'code'],
] as const

describe('the caret never rests in a hidden line prefix', () => {
  for (const [name, doc, word] of CASES) {
    const visible = doc.indexOf(word)
    const lineStart = doc.lastIndexOf('\n', visible) + 1

    it(`one step left from ${name}'s visible start is the line above`, async () => {
      const view = await open(doc, visible)
      await press(view, 'ArrowLeft')
      expect(view.state.selection.main.head).toBe(lineStart - 1)
      await press(view, 'ArrowRight')
      expect(view.state.selection.main.head).toBe(visible)
    })

    it(`a caret landing inside ${name}'s prefix takes its visible start, and typing lands there`, async () => {
      const view = await open(doc, lineStart)
      expect(view.state.selection.main.head).toBe(visible)
      await act(async () => {
        view.dispatch({ selection: { anchor: lineStart + 1 } })
      })
      await typeInto(view, 'X')
      expect(view.state.doc.toString()).toBe(`${doc.slice(0, visible)}X${doc.slice(visible)}`)
    })

    it(`Home on ${name} goes to its visible start`, async () => {
      const view = await open(doc, visible + 2)
      await press(view, 'Home')
      expect(view.state.selection.main.head).toBe(visible)
    })
  }
})

describe('a quote continued with Enter', () => {
  it('writes the next line inside the quote with nothing hidden or doubled', async () => {
    const view = await open('', 0)
    await typeInto(view, '> hello')
    await press(view, 'Enter')
    await typeInto(view, 'world')
    expect(view.state.doc.toString()).toBe('> hello\n> world')
    expect(view.state.selection.main.head).toBe(view.state.doc.length)
  })
})

describe('the rule holds where a widget draws over the prefix, and for every way left', () => {
  it('Home on a quoted or callout bullet seats at its marker, keeping the line in its box', async () => {
    for (const doc of ['intro\n> - item', 'intro\n> [!note] Head\n> - item']) {
      const view = await open(doc, doc.length)
      await press(view, 'Home')
      await typeInto(view, 'Z')
      expect(view.state.doc.toString()).toBe(doc.replace(/> - item$/, '> Z- item'))
      await cleanupEditor()
    }
  })

  it('Home on a quoted rule seats past its prefix', async () => {
    const view = await open('intro\n> ---', 'intro\n> ---'.length)
    await press(view, 'Home')
    expect(view.state.selection.main.head).toBe('intro\n> '.length)
  })

  it('an edit that leaves the caret inside a prefix seats it at the visible start', async () => {
    const view = await open('a[^1]\n\n[^1] one', 'a[^1]\n\n[^1]'.length)
    await typeInto(view, ':')
    expect(view.state.doc.toString()).toBe('a[^1]\n\n[^1]: one')
    expect(view.state.selection.main.head).toBe('a[^1]\n\n[^1]: '.length)
  })

  it('a word step left from the visible start leaves the line', async () => {
    const doc = 'intro\n> hello\n> world'
    const view = await open(doc, doc.indexOf('world'))
    await press(view, 'ArrowLeft', { ctrlKey: true })
    expect(view.state.selection.main.head).toBe(doc.indexOf('\n> world'))
  })

  it('Shift+ArrowLeft and Shift+Home never select the hidden prefix alone', async () => {
    const doc = 'intro\n> hello\n> world'
    const view = await open(doc, doc.indexOf('world'))
    await press(view, 'ArrowLeft', { shiftKey: true })
    expect(view.state.selection.main).toMatchObject({
      anchor: doc.indexOf('world'),
      head: doc.indexOf('\n> world'),
    })
    await act(async () => {
      view.dispatch({ selection: { anchor: doc.indexOf('world') + 3 } })
    })
    await press(view, 'Home', { shiftKey: true })
    expect(view.state.selection.main.head).toBe(doc.indexOf('world'))
  })
})

describe('a selection a change or a keystroke has to answer for', () => {
  it('a drop past a selection leaves the selection standing, and typing replaces it', async () => {
    const doc = '- alpha\n- beta word\n- gamma\n- delta'
    const word = doc.indexOf('word')
    const view = await mountEditor({ initialBody: doc })
    await act(async () => {
      view.focus()
      view.dispatch({ selection: { anchor: word, head: word + 4 } })
      const block = subBlockAt(docScan(view.state), 0)
      const changes = moveRange(doc, block, { at: doc.indexOf('- delta'), indent: '' }, false)!
      view.dispatch({ changes, userEvent: 'move.drop' })
    })
    expect(view.state.selection.main).toMatchObject({ from: 7, to: 11 })
    await typeInto(view, 'Z')
    expect(view.state.doc.toString()).toBe('- beta Z\n- gamma\n- alpha\n- delta')
  })

  it('a pick replacing the marker a selection sits in leaves a caret, and typing lands there', async () => {
    const doc = '```md\n- [x] a\n```'
    const box = doc.indexOf('x')
    const view = await mountEditor({ initialBody: doc })
    await act(async () => {
      view.focus()
      view.dispatch({ selection: { anchor: box, head: box + 1 } })
      applyEditorAction(view, 'list:ordered')
    })
    expect(view.state.selection.main).toMatchObject({ from: 6, to: 6 })
    await typeInto(view, 'Z')
    expect(view.state.doc.toString()).toBe('```md\nZ1. a\n```')
  })

  it('a line selected through the start of a carried block keeps the block’s lead', async () => {
    const doc = '- a\n- b\n  ```js\n  x\n  ```\n- c'
    const from = doc.indexOf('- b')
    const view = await mountEditor({ initialBody: doc })
    await act(async () => {
      view.focus()
      view.dispatch({ selection: { anchor: from, head: doc.indexOf('  ```js') } })
    })
    expect(view.state.selection.main.head).toBe(doc.indexOf('  ```js'))
    await press(view, 'Backspace')
    expect(view.state.doc.toString()).toBe('- a\n  ```js\n  x\n  ```\n- c')
  })
})

describe('Delete at a line end joins the next line by its visible text', () => {
  const CASES = [
    ['a quote into a quote', '> hello\n> world', '> helloworld'],
    ['a callout body into its head', '> [!note] Head\n> body', '> [!note] Headbody'],
    ['a nested quote into a quote', '> a\n> > b', '> ab'],
    ['a quoted code line', '> ```\n> one\n> two\n> ```', '> ```\n> onetwo\n> ```'],
    ['a quote into a plain line', 'hello\n> world', 'helloworld'],
  ] as const
  for (const [name, doc, joined] of CASES)
    it(name, async () => {
      const at = doc.includes('one') ? doc.indexOf('one') + 3 : doc.indexOf('\n')
      const view = await open(doc, at)
      await press(view, 'Delete')
      expect(view.state.doc.toString()).toBe(joined)
    })

  it('leaves the citations run to its own rules', async () => {
    const doc = 'a[^1] [^2]\n\n[^1]: one\n[^2]: two'
    const view = await open(doc, doc.indexOf('one') + 3)
    await press(view, 'Delete')
    expect(view.state.doc.toString()).toBe('a[^1] [^2]\n\n[^1]: one[^2]: two')
  })
})

describe('Tab on a page', () => {
  it('holds off an item and over a range, where a cell moves on', async () => {
    const view = await mountEditor({ initialBody: 'plain\n- a' })
    for (const selection of [{ anchor: 2 }, { anchor: 8, head: 9 }]) {
      await act(async () => view.dispatch({ selection }))
      for (const shiftKey of [false, true]) {
        const tab = new KeyboardEvent('keydown', { key: 'Tab', shiftKey })
        expect(runScopeHandlers(view, tab, 'editor')).toBe(true)
      }
    }
    expect(view.state.doc.toString()).toBe('plain\n- a')
  })
})

describe('⌘] and ⌘[ on an item', () => {
  it('are Tab and Shift-Tab, the item taking the marker of the list it joins', async () => {
    const doc = '- [ ] a\n\t- k\n- [ ] b'
    const view = await open(doc, doc.length)
    const mod = /Mac/.test(navigator.platform) ? { metaKey: true } : { ctrlKey: true }
    await press(view, ']', mod)
    expect(view.state.doc.toString()).toBe('- [ ] a\n\t- k\n\t- b')
    await press(view, '[', mod)
    expect(view.state.doc.toString()).toBe('- [ ] a\n\t- k\n- [ ] b')
  })
})

describe('a level change on a page', () => {
  it('carries what nests under the item, a fence and a callout\u2019s list included, and steps back out', async () => {
    for (const [doc, word, nested] of [
      [
        '- a\n- b\n  ```js\n  x\n  ```\n\t- c\n- d',
        'b',
        '- a\n\t- b\n\t  ```js\n\t  x\n\t  ```\n\t\t- c\n- d',
      ],
      ['> [!note] Head\n> - a\n> - b\n> \t- c', 'b', '> [!note] Head\n> - a\n> \t- b\n> \t\t- c'],
    ]) {
      const view = await open(doc, doc.indexOf(word))
      await press(view, 'Tab')
      expect(view.state.doc.toString()).toBe(nested)
      await press(view, 'Tab', { shiftKey: true })
      expect(view.state.doc.toString()).toBe(doc)
      await cleanupEditor()
    }
  })
  it('Backspace steps an item out with what nests under it', async () => {
    const doc = '1. a\n\t- b\n\t\t1. x\n\t- c'
    const view = await open(doc, doc.indexOf('b'))
    await press(view, 'Backspace')
    expect(view.state.doc.toString()).toBe('1. a\n2. b\n\t1. x\n\t- c')
  })
})

describe('Backspace on a page', () => {
  it('a marker Backspace on a page lands as a delete', async () => {
    const view = await open('- ', 2)
    const dispatch = vi.spyOn(view, 'dispatch')
    await press(view, 'Backspace')
    expect(view.state.doc.toString()).toBe('')
    expect(dispatch.mock.calls.map(([spec]) => (spec as TransactionSpec).userEvent)).toEqual([
      'delete',
    ])
  })
  it('an indented item steps out as a list write, so the run it joins counts on', async () => {
    const doc = '1. a\n\t- [ ] b\n2. c'
    const view = await open(doc, doc.indexOf('b'))
    const dispatch = vi.spyOn(view, 'dispatch')
    await press(view, 'Backspace')
    expect(view.state.doc.toString()).toBe('1. a\n2. b\n3. c')
    expect(dispatch.mock.calls.map(([spec]) => (spec as TransactionSpec).userEvent)).toEqual([
      'input.list',
    ])
  })
})
