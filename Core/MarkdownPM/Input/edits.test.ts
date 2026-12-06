import { describe, it, expect } from 'vitest'
import { scanDoc } from '../Engine/docScan'
import {
  marginSign,
  openLinkAt,
  linkAt,
  linkWithin,
  slotAt,
  continueListOnEnter,
  smartBackspace,
  canonicalizeCheckbox,
  autoPair,
  autoDelete,
  closeConstructOnEnter,
  closeBlockOnEnter,
  closeConstructOnShiftEnter,
  dashArrow,
  ellipsis,
  equations,
  headingHash,
  punctuation,
  bullet,
  sectionSign,
  indentListOnTab,
  outdentListOnShiftTab,
  continueBlockquoteOnEnter,
  calloutShorthand,
  shiftEnterEdit,
  wrapSelection,
  type Edit,
} from './edits'
import { editEvent, landEdit } from './listRenumber'
import type { FormatEdit } from './format'

const apply = (doc: string, e: Edit | FormatEdit): string =>
  landEdit(doc, 'changes' in e ? e.changes : [e], editEvent(e), 'page')

describe('list continuation (Enter)', () => {
  it('continues a bullet, preserving indent', () => {
    const doc = '  - item'
    const e = continueListOnEnter(scanDoc(doc), doc.length, doc.length)!
    expect(apply(doc, e)).toBe('  - item\n  - ')
  })
  it('increments an ordered marker', () => {
    const doc = '1. a'
    const e = continueListOnEnter(scanDoc(doc), doc.length, doc.length)!
    expect(apply(doc, e)).toBe('1. a\n2. ')
  })
  it('advances an alphabetical marker and restarts at A past Z', () => {
    const doc = 'Y. a\nZ. b'
    const e = continueListOnEnter(scanDoc(doc), 4, 4)!
    expect(apply(doc, e)).toBe('Y. a\nZ. \nA. b')
  })
  it('leaves a numbered sibling out of an alphabetical renumber', () => {
    const doc = 'A. a\n1. b'
    const e = continueListOnEnter(scanDoc(doc), 4, 4)!
    expect(apply(doc, e)).toBe('A. a\nB. \n1. b')
  })
  it('renumbers the following siblings when inserting mid-list (1,2 → 1,2,3)', () => {
    const doc = '1. a\n2. b'
    const e = continueListOnEnter(scanDoc(doc), 4, 4)!
    expect(apply(doc, e)).toBe('1. a\n2. \n3. b')
    expect(e.selection).toBe(8)
  })
  it('renumbers a longer run (1,2,3 → insert at 1 → 1,2,3,4)', () => {
    const doc = '1. a\n2. b\n3. c'
    const e = continueListOnEnter(scanDoc(doc), 4, 4)!
    expect(apply(doc, e)).toBe('1. a\n2. \n3. b\n4. c')
  })
  it('continues a checkbox as a fresh unchecked box', () => {
    const doc = '- [x] done'
    const e = continueListOnEnter(scanDoc(doc), doc.length, doc.length)!
    expect(apply(doc, e)).toBe('- [x] done\n- [ ] ')
  })
  it('continues the marker as written, so a plus stays a plus and a plus task empties its box', () => {
    for (const [doc, written] of [
      ['+ a', '+ a\n+ '],
      ['+ [x] a', '+ [x] a\n+ [ ] '],
    ])
      expect(apply(doc, continueListOnEnter(scanDoc(doc), doc.length, doc.length)!)).toBe(written)
  })
  it('continues even on an empty item — no auto-exit (Enter always breeds a bullet)', () => {
    const doc = '- '
    const e = continueListOnEnter(scanDoc(doc), doc.length, doc.length)!
    expect(apply(doc, e)).toBe('- \n- ')
    expect(e.selection).toBe(5)
  })
  it('does not fire on a non-list line', () => {
    expect(continueListOnEnter(scanDoc('plain'), 5, 5)).toBeNull()
  })
  it('leaves list-shaped lines inside a code block or display math alone, on a page but not in a cell', () => {
    for (const fence of ['```', '$$']) {
      const doc = `${fence}\n1. one\n2. two\n- name: a\n${fence}`
      const scan = scanDoc(doc)
      for (const line of ['1. one', '- name: a']) {
        const end = doc.indexOf(line) + line.length
        expect(continueListOnEnter(scan, end, end)).toBeNull()
        expect(indentListOnTab(scan, end, end)).toBeNull()
        expect(continueListOnEnter(scanDoc(doc, 'lists'), end, end)).not.toBeNull()
      }
      const text = doc.indexOf('one')
      expect(smartBackspace(scan, text, text)).toBeNull()
    }
    const nested = '- a\n  $$\n  - x\n  $$'
    const x = nested.indexOf('x')
    expect(smartBackspace(scanDoc(nested), x, x)).toBeNull()
  })
  it('takes every list key on a list-shaped line inside a Markdown code block', () => {
    const doc = '```md\n1. one\n- name: a\n```'
    const scan = scanDoc(doc)
    const one = doc.indexOf('one')
    const end = one + 'one'.length
    expect(apply(doc, continueListOnEnter(scan, end, end)!)).toBe(
      '```md\n1. one\n2. \n- name: a\n```',
    )
    const name = doc.indexOf('a\n```')
    expect(apply(doc, indentListOnTab(scan, name + 1, name + 1)!)).toBe(
      '```md\n1. one\n\t- name: a\n```',
    )
    expect(apply(doc, smartBackspace(scan, one, one)!)).toBe('```md\none\n- name: a\n```')
    expect(apply(doc, continueListOnEnter(scan, name + 1, name + 1)!)).toBe(
      '```md\n1. one\n- name: a\n- \n```',
    )
    const box = '```md\n- [ ] \n```'
    expect(apply(box, smartBackspace(scanDoc(box), 12, 12)!)).toBe('```md\n\n```')
  })
})

describe('list outdent (Shift+Tab)', () => {
  it('removes one level: a tab, or two spaces', () => {
    const steps = ['    - x']
    for (let doc = steps[0]; ; ) {
      const e = outdentListOnShiftTab(scanDoc(doc), doc.length, doc.length)
      if (!e) break
      doc = apply(doc, e)
      steps.push(doc)
    }
    expect(steps).toEqual(['    - x', '  - x', '- x'])
    expect(apply('\t  - x', outdentListOnShiftTab(scanDoc('\t  - x'), 5, 5)!)).toBe('  - x')
  })
  it('takes the marker of the list it joins, a task\u2019s box emptied', () => {
    const doc = '- [x] a\n\t- kid'
    const e = outdentListOnShiftTab(scanDoc(doc), doc.length, doc.length)!
    expect(apply(doc, e)).toBe('- [x] a\n- [ ] kid')
    expect(e.selection).toBe(doc.length + 3)
    const inMarker = doc.indexOf('\t') + 2
    expect(outdentListOnShiftTab(scanDoc(doc), inMarker, inMarker)!.selection).toBe(
      '- [x] a\n- [ ] '.length,
    )
  })
  it('keeps its marker where the level stays', () => {
    const doc = '- [ ] a\n - x'
    expect(apply(doc, outdentListOnShiftTab(scanDoc(doc), doc.length, doc.length)!)).toBe(
      '- [ ] a\n- x',
    )
  })
  it('cuts an odd indent back to the level above, leaving none of it', () => {
    const out = (doc: string): string =>
      apply(doc, outdentListOnShiftTab(scanDoc(doc), doc.length, doc.length)!)
    expect(out('- a\n   - b')).toBe('- a\n- b')
    expect(out('- a\n \t- b')).toBe('- a\n- b')
    expect(out('\t\t\t\t- d')).toBe('\t\t- d')
  })
  it('carries what nests under the item, each line giving up the item\u2019s indent by width', () => {
    const out = (doc: string, word: string): string => {
      const pos = doc.indexOf(word)
      return apply(doc, outdentListOnShiftTab(scanDoc(doc), pos, pos)!)
    }
    expect(out('- a\n\t- b\n\t\t- c\n\t- d', 'b')).toBe('- a\n- b\n\t- c\n\t- d')
    expect(out('- a\n   - b\n     - c', 'b')).toBe('- a\n- b\n  - c')
    expect(out('- a\n\t- b\n\t  ```js\n\t  x\n\t  ```', 'b')).toBe('- a\n- b\n  ```js\n  x\n  ```')
    expect(out('> - a\n> \t- b\n> \t\t- c', 'b')).toBe('> - a\n> - b\n> \t- c')
    expect(out('- a\n  - b\n\t  - c', 'b')).toBe('- a\n- b\n  - c')
    expect(out('- a\n  - b\n\t\t- c', 'b')).toBe('- a\n- b\n\t- c')
    expect(out('1. a\n   - x\n\t\t- y', 'x')).toBe('1. a\n2. x\n\t- y')
    expect(out(' - a\n  - b', 'a')).toBe('- a\n - b')
  })
})

describe('smart backspace (whole marker, all markers)', () => {
  const atContentStart = (doc: string, marker: string): Edit | FormatEdit | null => {
    const cs = doc.indexOf(marker) + marker.length
    return smartBackspace(scanDoc(doc), cs, cs)
  }
  it('deletes a checkbox marker, caret to line start', () => {
    const doc = '- [ ] task'
    const e = atContentStart(doc, '- [ ] ')!
    expect(apply(doc, e)).toBe('task')
    expect(e.selection).toBe(0)
  })
  it('deletes bullet / ordered / blockquote / heading markers', () => {
    expect(apply('- x', atContentStart('- x', '- ')!)).toBe('x')
    expect(apply('1. x', atContentStart('1. x', '1. ')!)).toBe('x')
    expect(apply('> x', atContentStart('> x', '> ')!)).toBe('x')
    expect(apply('## x', atContentStart('## x', '## ')!)).toBe('x')
  })
  it('takes a whole list marker from a caret inside it, leaving no space or half a box', () => {
    const at = (doc: string, pos: number): string =>
      apply(doc, smartBackspace(scanDoc(doc), pos, pos)!)
    expect(at('- x', 1)).toBe('x')
    expect(at('-  x', 2)).toBe('x')
    expect(at('- [ ] x', 3)).toBe('x')
    expect(at('> [!note] Head\n> - x', 18)).toBe('> [!note] Head\n> x')
    expect(at('> - item', 3)).toBe('> item')
    expect(at('> 1. item', 4)).toBe('> item')
    expect(at('> - item', 2)).toBe('- item')
    expect(smartBackspace(scanDoc('> [!note] x\n> - item'), 14, 14)).toBeNull()
    expect(smartBackspace(scanDoc('## x'), 1, 1)).toBeNull()
  })
  it('steps an indented item out a level, wearing the marker of the list it joins', () => {
    const at = (doc: string, pos = doc.length): string =>
      apply(doc, smartBackspace(scanDoc(doc), pos, pos)!)
    expect(at('- Black Primer\n\t- [ ] Missiles\n\t- [ ] ')).toBe(
      '- Black Primer\n\t- [ ] Missiles\n- ',
    )
    const worded = '- [x] a\n\t- kid'
    expect(at(worded, worded.indexOf('kid'))).toBe('- [x] a\n- [ ] kid')
    const deep = '- a\n\t- b\n\t\t- c'
    expect(at(deep, deep.indexOf('c'))).toBe('- a\n\t- b\n\t- c')
    const held = '- a\n\t- [ ] b\n\t\t- c\n\t- [ ] d'
    expect(at(held, held.indexOf('b'))).toBe('- a\n- b\n\t- c\n\t- [ ] d')
    expect(at('para\n\n\t- b', 9)).toBe('para\n\n- b')
  })
  it('steps out from a caret anywhere on the marker, resting it at the item\u2019s words', () => {
    const run = '1. a\n\t1. b\n2. c'
    const edge = run.indexOf('\t') + 1
    expect(apply(run, smartBackspace(scanDoc(run), edge, edge)!)).toBe('1. a\n2. b\n3. c')
    const doc = '- a\n\t- b'
    for (const pos of [5, 6, 7]) {
      const e = smartBackspace(scanDoc(doc), pos, pos)!
      expect(apply(doc, e)).toBe('- a\n- b')
      expect(e.selection).toBe('- a\n- '.length)
    }
    expect(smartBackspace(scanDoc('- a\n- b'), 4, 4)).toBeNull()
  })
  it('only fires at content-start, not mid-content', () => {
    expect(smartBackspace(scanDoc('- abc'), 4, 4)).toBeNull()
  })
  it('measures only what the editor draws as a marker', () => {
    expect(smartBackspace(scanDoc('    # x'), 6, 6)).toBeNull()
    expect(smartBackspace(scanDoc('>x'), 1, 1)).toBeNull()
  })
  it('joins a fence line at its drawn start, taking the hidden list indent or quote prefix with it', () => {
    const listed = '- item\n  ```\n  code\n  ```'
    expect(apply(listed, atContentStart(listed, '```\n  ')!)).toBe('- item\n  ```code\n  ```')
    const quoted = '> ```\n> code\n> ```'
    expect(apply(quoted, atContentStart(quoted, '```\n> ')!)).toBe('> ```code\n> ```')
  })
})

describe('checkbox canonicalization', () => {
  it('-[] + space → "- [ ] " with caret after', () => {
    const doc = '-[]'
    const e = canonicalizeCheckbox(scanDoc(doc), 3, 3, ' ')!
    expect(apply(doc, e)).toBe('- [ ] ')
    expect(e.selection).toBe(6)
  })
  it('-[x] + space → "- [x] "', () => {
    const doc = '-[x]'
    expect(apply(doc, canonicalizeCheckbox(scanDoc(doc), 4, 4, ' ')!)).toBe('- [x] ')
  })
  it('-[X] + space → "- [x] "', () => {
    const doc = '-[X]'
    expect(apply(doc, canonicalizeCheckbox(scanDoc(doc), 4, 4, ' ')!)).toBe('- [x] ')
  })
  it('keeps the bullet that typed the box, and its indent', () => {
    for (const [doc, written] of [
      ['+[]', '+ [ ] '],
      ['  +[x]', '  + [x] '],
    ])
      expect(apply(doc, canonicalizeCheckbox(scanDoc(doc), doc.length, doc.length, ' ')!)).toBe(
        written,
      )
  })
  it('a fence line keeps its marker on backspace', () => {
    const doc = '```\n- [ ] \n```'
    expect(smartBackspace(scanDoc(doc), 10, 10)).toBeNull()
  })
  it('-[] writes a box at a line’s start in a Markdown code block, past the block’s lead', () => {
    for (const [doc, written] of [
      ['```md\n-[]\n```', '```md\n- [ ] \n```'],
      ['  ```md\n  -[]\n  ```', '  ```md\n  - [ ] \n  ```'],
      ['> ```md\n> -[]\n> ```', '> ```md\n> - [ ] \n> ```'],
    ]) {
      const end = doc.lastIndexOf('\n')
      expect(apply(doc, canonicalizeCheckbox(scanDoc(doc), end, end, ' ')!)).toBe(written)
    }
  })
  it('stays literal everywhere else in code', () => {
    for (const doc of [
      '```md\nx -[]\n```',
      '```md\n- -[]\n```',
      '```md diff\n-[]\n```',
      '```js\n-[]\n```',
      '```js\n-[x]\n```',
      '```\n-[]\n```',
    ]) {
      const end = doc.lastIndexOf('\n')
      expect(canonicalizeCheckbox(scanDoc(doc), end, end, ' ')).toBeNull()
    }
  })
})

describe('auto-pair + auto-delete', () => {
  it('** completes to **|** (caret between the pairs)', () => {
    const e = autoPair(scanDoc('*'), 1, 1, '*')!
    expect(apply('*', e)).toBe('****')
    expect(e.selection).toBe(2)
  })
  // Only the doubled form is a marker, so the first press must leave the character alone — a lone `~` or `=` is prose or arithmetic, and pairing it would put a closer in the middle of both.
  for (const ch of ['~', '=']) {
    it(`${ch} does nothing alone and completes to ${ch}${ch}|${ch}${ch} on the second`, () => {
      expect(autoPair(scanDoc(''), 0, 0, ch)).toBeNull()
      const e = autoPair(scanDoc(ch), 1, 1, ch)!
      expect(apply(ch, e)).toBe(ch.repeat(4))
      expect(e.selection).toBe(2)
    })
  }
  it('single [ pairs at line start, not after a word char', () => {
    expect(autoPair(scanDoc(''), 0, 0, '[')).toEqual({ from: 0, to: 0, insert: '[]', selection: 1 })
    expect(autoPair(scanDoc('-'), 1, 1, '[')).toBeNull()
  })
  it('backspace inside an empty pair deletes both halves', () => {
    const e = autoDelete(scanDoc('[]'), 1, 1)!
    expect(apply('[]', e)).toBe('')
  })
  it('{ pairs as a bracket, nests with the others, and deletes as a pair', () => {
    expect(apply('', autoPair(scanDoc(''), 0, 0, '{')!)).toBe('{}')
    expect(apply('[]', autoPair(scanDoc('[]'), 1, 1, '{')!)).toBe('[{}]')
    expect(apply('{}', autoPair(scanDoc('{}'), 1, 1, '(')!)).toBe('{()}')
    expect(apply('{}', autoDelete(scanDoc('{}'), 1, 1)!)).toBe('')
  })
  it('Brackets off leaves [[ unpaired too', () => {
    expect(autoPair(scanDoc('['), 1, 1, '[', { pairBrackets: false })).toBeNull()
  })
  it('[[ collapses the existing closer instead of stacking a stray ]', () => {
    const e = autoPair(scanDoc('[]'), 1, 1, '[')!
    expect(apply('[]', e)).toBe('[[]]')
    expect(e.selection).toBe(2)
  })
  it('(( collapses the existing closer', () => {
    const e = autoPair(scanDoc('()'), 1, 1, '(')!
    expect(apply('()', e)).toBe('(())')
    expect(e.selection).toBe(2)
  })
  it('quotes pair at line start / after whitespace', () => {
    expect(autoPair(scanDoc(''), 0, 0, '"')).toMatchObject({ insert: '""', selection: 1 })
    expect(autoPair(scanDoc('say '), 4, 4, "'")).toMatchObject({ insert: "''", selection: 5 })
  })
  it('a quote right after a word char stays literal (apostrophes / units)', () => {
    expect(autoPair(scanDoc('don'), 3, 3, "'")).toBeNull()
    expect(autoPair(scanDoc('5'), 1, 1, '"')).toBeNull()
  })
  it('typing a quote over its own closer steps past it (no stray)', () => {
    const e = autoPair(scanDoc("''"), 1, 1, "'")!
    expect(e.insert).toBe('')
    expect(e.selection).toBe(2)
  })
  it('backspace inside an empty quote pair deletes both halves', () => {
    expect(apply('""', autoDelete(scanDoc('""'), 1, 1)!)).toBe('')
    expect(apply("''", autoDelete(scanDoc("''"), 1, 1)!)).toBe('')
  })
  it('single emphasis * / _ / ` pair when not after a word char', () => {
    expect(apply('', autoPair(scanDoc(''), 0, 0, '*')!)).toBe('**')
    expect(autoPair(scanDoc('say '), 4, 4, '_')).toMatchObject({ insert: '__', selection: 5 })
    expect(autoPair(scanDoc(''), 0, 0, '`')).toMatchObject({ insert: '``', selection: 1 })
  })
  it('emphasis stays literal after a word char (2 * 3, snake_case)', () => {
    expect(autoPair(scanDoc('2 '), 2, 2, '*')).toEqual({
      from: 2,
      to: 2,
      insert: '**',
      selection: 3,
    })
    expect(autoPair(scanDoc('x'), 1, 1, '*')).toBeNull()
    expect(autoPair(scanDoc('foo'), 3, 3, '_')).toBeNull()
  })
  it('the second * still promotes the pair to bold (**|**)', () => {
    const e = autoPair(scanDoc('**'), 1, 1, '*')!
    expect(apply('**', e)).toBe('****')
    expect(e.selection).toBe(2)
  })
  it('backspace inside an empty emphasis pair deletes both halves', () => {
    expect(apply('**', autoDelete(scanDoc('**'), 1, 1)!)).toBe('')
    expect(apply('``', autoDelete(scanDoc('``'), 1, 1)!)).toBe('')
  })
  it('nothing pairs against a character on either side of the caret', () => {
    expect(autoPair(scanDoc('foo'), 3, 3, '(')).toBeNull()
    expect(autoPair(scanDoc('end.'), 4, 4, '"')).toBeNull()
    expect(autoPair(scanDoc(' .'), 1, 1, '(')).toBeNull()
    expect(autoPair(scanDoc(' word'), 1, 1, '[')).toBeNull()
  })
  it('a link target still pairs its parenthesis after the label', () => {
    expect(apply('[label]', autoPair(scanDoc('[label]'), 7, 7, '(')!)).toBe('[label]()')
  })
  it('pairs inside existing pair syntax', () => {
    expect(apply('()', autoPair(scanDoc('()'), 1, 1, '_')!)).toBe('(__)')
    expect(apply('****', autoPair(scanDoc('****'), 2, 2, '"')!)).toBe('**""**')
  })
  it('closing brackets step over their closer', () => {
    for (const ch of [')', ']', '}']) {
      const doc = `a${ch}`
      const e = autoPair(scanDoc(doc), 1, 1, ch)!
      expect(e.insert).toBe('')
      expect(e.selection).toBe(2)
    }
    expect(autoPair(scanDoc('a)'), 1, 1, ')', { pairBrackets: false })).toBeNull()
  })
  it('backspace inside a closer deletes one marker, not the pair it straddles', () => {
    for (const [doc, c] of [
      ['**bold**', 7],
      ['***word***', 8],
      ['***word***', 9],
      ['~~s~~', 4],
      ['==h==', 4],
      ['__b__', 4],
      ['"q""', 3],
      ["don''", 4],
    ] as const) {
      expect(autoDelete(scanDoc(doc), c, c)).toBeNull()
    }
  })
  it('backspace still deletes an empty symmetric pair one layer at a time', () => {
    expect(apply('******', autoDelete(scanDoc('******'), 3, 3)!)).toBe('****')
    expect(apply('a ** b', autoDelete(scanDoc('a ** b'), 3, 3)!)).toBe('a  b')
    expect(apply('f()', autoDelete(scanDoc('f()'), 2, 2)!)).toBe('f')
  })
  it('the last * of a bold-italic closer steps over instead of stacking', () => {
    const e = autoPair(scanDoc('***b***'), 6, 6, '*')!
    expect(e.insert).toBe('')
    expect(e.selection).toBe(7)
  })
  it('a doubled-only closer steps over from inside its content', () => {
    for (const ch of ['~', '=']) {
      const doc = `${ch}${ch}s${ch}${ch}`
      const e = autoPair(scanDoc(doc), 3, 3, ch)!
      expect(e.insert).toBe('')
      expect(e.selection).toBe(4)
    }
  })
  it('a marker typed before an existing opener never steps into it', () => {
    expect(autoPair(scanDoc('a **b**'), 2, 2, '*')).toMatchObject({ insert: '**', selection: 3 })
    expect(autoPair(scanDoc('a "b"'), 2, 2, '"')).toMatchObject({ insert: '""', selection: 3 })
    expect(autoPair(scanDoc('*a**b**'), 2, 2, '*')).toBeNull()
  })
  it('Wrap Selections wraps a selection and keeps it selected, so a second marker doubles', () => {
    const on = { wrapSelections: true }
    const doc = 'a word b'
    for (const [ch, out] of [
      ['*', 'a *word* b'],
      ['"', 'a "word" b'],
      ['`', 'a `word` b'],
      ['(', 'a (word) b'],
      ['[', 'a [word] b'],
      ['{', 'a [word] b'],
    ] as const) {
      const e = wrapSelection(scanDoc(doc), 2, 6, ch, on)!
      expect(apply(doc, e)).toBe(out)
      expect([e.selection, e.head]).toEqual([3, 7])
    }
    const spaced = wrapSelection(scanDoc(doc), 1, 7, '"', on)!
    expect(apply(doc, spaced)).toBe('a "word" b')
    expect([spaced.selection, spaced.head]).toEqual([3, 7])
  })
  it('Wrap Selections opens past a line’s prefix', () => {
    const on = { wrapSelections: true }
    for (const [doc, out] of [
      ['# word', '# *word*'],
      ['> word', '> *word*'],
    ])
      expect(apply(doc, wrapSelection(scanDoc(doc), 0, doc.length, '*', on)!)).toBe(out)
  })
  it('repeating a wrap over its own result cycles instead of compounding', () => {
    const on = { wrapSelections: true }
    const cycle = (ch: string, ...states: string[]) => {
      let doc = 'a word b'
      let sel = 2
      for (const want of states) {
        const e = wrapSelection(scanDoc(doc), sel, sel + 4, ch, on)!
        doc = apply(doc, e)
        sel = e.selection
        expect(doc).toBe(`a ${want} b`)
        expect(e.head).toBe(sel + 4)
      }
    }
    cycle('[', '[word]', '[[word]]', '{word}', '{{word}}', '[word]')
    cycle('{', '[word]', '[[word]]', '{word}')
    cycle('*', '*word*', '**word**', 'word', '*word*')
    cycle('~', '~word~', '~~word~~', 'word')
    cycle('=', '=word=', '==word==', 'word')
    cycle('_', '_word_', '__word__', 'word')
    cycle('`', '`word`', '``word``', 'word')
    cycle('"', '"word"', "'word'", 'word')
    cycle("'", '"word"', "'word'", 'word')
    cycle('(', '(word)', '((word))')
    expect(wrapSelection(scanDoc('x `*word*` y'), 4, 8, '*', on)).toBeNull()
    expect(apply("rock'n'roll", wrapSelection(scanDoc("rock'n'roll"), 5, 6, '"', on)!)).toBe(
      'rock\'"n"\'roll',
    )
    expect(apply('my__var__name', wrapSelection(scanDoc('my__var__name'), 4, 7, '_', on)!)).toBe(
      'my___var___name',
    )
  })
  it('Wrap Selections stays off by default, per group, in code, and for markers across lines', () => {
    expect(wrapSelection(scanDoc('a word'), 2, 6, '*')).toBeNull()
    expect(
      wrapSelection(scanDoc('a word'), 2, 6, '"', { wrapSelections: true, pairQuotes: false }),
    ).toBeNull()
    expect(wrapSelection(scanDoc('a word'), 2, 6, 'x', { wrapSelections: true })).toBeNull()
    expect(wrapSelection(scanDoc('`a word`'), 3, 7, '*', { wrapSelections: true })).toBeNull()
    expect(wrapSelection(scanDoc('one\ntwo'), 0, 7, '*', { wrapSelections: true })).toBeNull()
    expect(wrapSelection(scanDoc('one\ntwo'), 0, 7, '(', { wrapSelections: true })).toEqual({
      from: 0,
      to: 7,
      insert: '(one\ntwo)',
      selection: 1,
      head: 8,
    })
  })
  it('a closer steps over even after an earlier spaced marker on the line', () => {
    const e = autoPair(scanDoc('5 * 3 is *fif*'), 13, 13, '*')!
    expect(e.insert).toBe('')
    expect(e.selection).toBe(14)
  })
  it('typing the closing ** of bold steps over instead of stacking markers', () => {
    const e = autoPair(scanDoc('**bold**'), 7, 7, '*')!
    expect(e.insert).toBe('')
    expect(e.selection).toBe(8)
  })
  it('a closer still steps over itself after a word', () => {
    const e = autoPair(scanDoc('"word"'), 5, 5, '"')!
    expect(e.insert).toBe('')
    expect(e.selection).toBe(6)
  })
  it('each pair group follows its own setting', () => {
    expect(autoPair(scanDoc(''), 0, 0, '(', { pairBrackets: false })).toBeNull()
    expect(autoPair(scanDoc(''), 0, 0, '*', { pairMarkers: false })).toBeNull()
    expect(autoPair(scanDoc(''), 0, 0, '"', { pairQuotes: false })).toBeNull()
    expect(autoPair(scanDoc(''), 0, 0, '"', { pairBrackets: false })).toMatchObject({
      insert: '""',
      selection: 1,
    })
    expect(autoDelete(scanDoc('[]'), 1, 1, { deletePairsTogether: false })).toBeNull()
  })
})

describe('close construct on Enter', () => {
  it('jumps past a single empty closer', () => {
    const e = closeConstructOnEnter(scanDoc('[]'), 1, 1)!
    expect(e.selection).toBe(2)
    expect(e.insert).toBe('')
  })
  it('double-jumps an empty [[ | ]]', () => {
    expect(closeConstructOnEnter(scanDoc('[[]]'), 2, 2)!.selection).toBe(4)
  })
  it('closes a connection with content: [[word|]] → past ]]', () => {
    expect(closeConstructOnEnter(scanDoc('[[word]]'), 6, 6)!.selection).toBe(8)
  })
  it('closes a quote / emphasis with content (caret before the closer)', () => {
    expect(closeConstructOnEnter(scanDoc('"hi"'), 3, 3)!.selection).toBe(4)
    expect(closeConstructOnEnter(scanDoc('*hi*'), 3, 3)!.selection).toBe(4)
    expect(closeConstructOnEnter(scanDoc('**hi**'), 4, 4)!.selection).toBe(6)
    expect(closeConstructOnEnter(scanDoc('***hi***'), 5, 5)!.selection).toBe(8)
    expect(closeConstructOnEnter(scanDoc('"a""b"'), 2, 2)!.selection).toBe(3)
  })
  it('does nothing when the char ahead is not a matching closer', () => {
    expect(closeConstructOnEnter(scanDoc('hello)'), 5, 5)).toBeNull()
    expect(closeConstructOnEnter(scanDoc('plain'), 5, 5)).toBeNull()
  })
  it('does NOT close a new pair following an already-closed one (parity, not presence)', () => {
    expect(closeConstructOnEnter(scanDoc('**a****b**'), 5, 5)).toBeNull()
    expect(closeConstructOnEnter(scanDoc('"a""b"'), 3, 3)).toBeNull()
  })
  it('steps past a text color’s closing =, read from its token, and leaves a prose = alone', () => {
    expect(closeConstructOnEnter(scanDoc('=🔴hi='), 5, 5)!.selection).toBe(6)
    expect(closeConstructOnShiftEnter(scanDoc('=🔴hi='), 5, 5)).not.toBeNull()
    expect(closeConstructOnEnter(scanDoc('x = 1, y = 2'), 9, 9)).toBeNull()
    expect(closeConstructOnEnter(scanDoc('a=b'), 1, 1)).toBeNull()
    expect(closeConstructOnEnter(scanDoc('=🔴='), 3, 3)).toBeNull()
  })
  it('steps past a highlight’s closing ==, read from its token, past a == inside code', () => {
    expect(closeConstructOnEnter(scanDoc('a ==a `==` b== c'), 12, 12)!.selection).toBe(14)
  })
  it('steps past an empty highlight pair, as an empty bold pair does', () => {
    expect(closeConstructOnEnter(scanDoc('===='), 2, 2)!.selection).toBe(4)
    expect(closeConstructOnEnter(scanDoc('****'), 2, 2)!.selection).toBe(4)
  })
})

describe('backticks pair once', () => {
  const typed = (keys: string): { doc: string; caret: number } => {
    let doc = ''
    let caret = 0
    for (const ch of keys) {
      const e = autoPair(scanDoc(doc), caret, caret, ch)
      if (e) {
        doc = apply(doc, e)
        caret = e.selection
      } else {
        doc = doc.slice(0, caret) + ch + doc.slice(caret)
        caret += 1
      }
    }
    return { doc, caret }
  }

  it('reads three backticks at a line start as exactly the fence being typed', () => {
    expect(typed('`')).toEqual({ doc: '``', caret: 1 })
    expect(typed('``')).toEqual({ doc: '``', caret: 2 })
    expect(typed('```')).toEqual({ doc: '```', caret: 3 })
    expect(typed('````')).toEqual({ doc: '````', caret: 4 })
  })
})

describe('close a block on Enter', () => {
  const enter = (doc: string, at = doc.length, typed = false, settings = {}): string | null => {
    const e = closeBlockOnEnter(scanDoc(doc), at, at, settings, typed)
    return e && `${apply(doc, e).slice(0, e.selection)}|${apply(doc, e).slice(e.selection)}`
  }

  it('closes a display-math block nothing closes', () => {
    expect(enter('$$')).toBe('$$\n|\n$$')
    expect(enter('  $$ ')).toBe('  $$ \n  |\n  $$')
  })

  it('closes a math block just typed above another, whose opener it took', () => {
    const doc = 'intro\n$$\n\ntext\n$$\nx^2\n$$'
    const at = doc.indexOf('$$') + 2
    expect(enter(doc, at, true)).toBe('intro\n$$\n|\n$$\n\ntext\n$$\nx^2\n$$')
    expect(enter(doc, at)).toBeNull()
  })

  it('leaves a balanced math block to plain Enter', () => {
    const doc = '$$\nx^2\n$$'
    expect(enter(doc, 2)).toBeNull()
    expect(enter(doc)).toBeNull()
    expect(enter('$$\nx\n$$\n\ntext\n$$', 7, true)).toBeNull()
  })

  it('closes a fence nothing closes, in the fence’s own prefix and length', () => {
    expect(enter('```')).toBe('```\n|\n```')
    expect(enter('```ts')).toBe('```ts\n|\n```')
    expect(enter('> ````')).toBe('> ````\n> |\n> ````')
  })

  it('closes a fence just typed above another, whether it took the closer or the opener', () => {
    const bare = '```\nprose\n\n```\ncode\n```'
    expect(enter(bare, 3, true)).toBe('```\n|\n```\nprose\n\n```\ncode\n```')
    const tagged = '```\nprose\n\n```js\ncode\n```'
    expect(enter(tagged, 3, true)).toBe('```\n|\n```\nprose\n\n```js\ncode\n```')
  })

  it('leaves an existing block’s opener to plain Enter, samples and all', () => {
    expect(enter('```js\ncode\n```', 5, true)).toBeNull()
    expect(enter('````md\n```js\nx\n```\n````', 6, true)).toBeNull()
  })

  it('leaves a finished block’s opener to plain Enter once the typing has moved on, whatever sits below', () => {
    expect(enter('```js\ncode\n```\n\n```', 5)).toBeNull()
  })

  it('stands down mid-line, inside a table, and with pairing off', () => {
    expect(enter('```ts', 4)).toBeNull()
    expect(enter('| a |\n| --- |\n$$')).toBeNull()
    expect(enter('```latex\n$$\n```\n\ntext\n$$', 11, true)).toBeNull()
    expect(enter('$$', 2, false, { pairMarkers: false })).toBeNull()
  })
})

describe('Shift+Enter closes the construct first, then breaks the line', () => {
  it('closes then newlines: "hi|" → "hi"\\n|', () => {
    const e = closeConstructOnShiftEnter(scanDoc('"hi"'), 3, 3)!
    expect(apply('"hi"', e)).toBe('"hi"\n')
  })
  it('connection: [[word|]] → [[word]]\\n|', () => {
    expect(apply('[[word]]', closeConstructOnShiftEnter(scanDoc('[[word]]'), 6, 6)!)).toBe(
      '[[word]]\n',
    )
  })
  it('is null outside any construct (falls back to a plain break)', () => {
    expect(closeConstructOnShiftEnter(scanDoc('plain'), 5, 5)).toBeNull()
  })
})

describe('dash + arrow auto-format', () => {
  it('a dash inside an address with balanced parens stays literal', () => {
    const doc = '[w](Notes_(a)_b--)'
    const c = doc.length - 1
    expect(dashArrow(scanDoc(doc), c, c, 'x')).toBeNull()
  })
  it('an arrow typed inside a link address stays literal', () => {
    expect(dashArrow(scanDoc('[w](a-)'), 6, 6, '>')).toBeNull()
  })
  it('a dash inside a connection stays literal, closed or still open', () => {
    expect(dashArrow(scanDoc('[[A --'), 6, 6, 'b')).toBeNull()
    expect(dashArrow(scanDoc('[[A --]]'), 6, 6, 'b')).toBeNull()
  })
  it('a caret just past a closer is prose, so the dash before it converts', () => {
    expect(dashArrow(scanDoc('[[A]]-'), 6, 6, '>')).toEqual({
      from: 5,
      to: 6,
      insert: '→',
      selection: 6,
    })
  })
  it('a caret resting directly before a connection is outside it, so the dash before it converts', () => {
    for (const doc of ['see -[[B]]', 'see -![[B]]'])
      expect(dashArrow(scanDoc(doc), 5, 5, '>')).toEqual({
        from: 4,
        to: 5,
        insert: '→',
        selection: 5,
      })
  })
  it('-- then a letter → em-dash', () => {
    const doc = '--'
    const e = dashArrow(scanDoc(doc), 2, 2, 'a')!
    expect(apply('--', e)).toBe('—a')
  })
  it('preserves --- (HR)', () => {
    expect(dashArrow(scanDoc('--'), 2, 2, '-')).toBeNull()
  })
  it('-> → → and <- → ←', () => {
    expect(apply('-', dashArrow(scanDoc('-'), 1, 1, '>')!)).toBe('→')
    expect(apply('<', dashArrow(scanDoc('<'), 1, 1, '-')!)).toBe('←')
  })
  it('<-> → ↔ (two-step chain)', () => {
    const afterBackArrow = apply('<', dashArrow(scanDoc('<'), 1, 1, '-')!)
    expect(afterBackArrow).toBe('←')
    expect(apply(afterBackArrow, dashArrow(scanDoc(afterBackArrow), 1, 1, '>')!)).toBe('↔')
  })
  it('spaced " - " second space → en-dash', () => {
    const doc = 'a -'
    expect(apply(doc, dashArrow(scanDoc(doc), 3, 3, ' ')!)).toBe('a – ')
  })
  it('>> → » and << → «, leaving a nested blockquote opener alone', () => {
    expect(apply('a >', dashArrow(scanDoc('a >'), 3, 3, '>')!)).toBe('a »')
    expect(apply('a <', dashArrow(scanDoc('a <'), 3, 3, '<')!)).toBe('a «')
    expect(dashArrow(scanDoc('>'), 1, 1, '>')).toBeNull()
    expect(apply('> >', dashArrow(scanDoc('> >'), 3, 3, '>')!)).toBe('> »')
    expect(apply('"a >', dashArrow(scanDoc('"a >'), 4, 4, '>')!)).toBe('"a »')
    expect(dashArrow(scanDoc('a >'), 3, 3, '>', { transformArrows: false })).toBeNull()
  })
  it('an HTML comment keeps its dashes', () => {
    expect(dashArrow(scanDoc('<!--'), 4, 4, ' ')).toBeNull()
    expect(dashArrow(scanDoc('<!-- c --'), 9, 9, '>')).toBeNull()
  })
  it('dashes off leaves every dash literal', () => {
    const off = { transformDashes: false }
    expect(dashArrow(scanDoc('--'), 2, 2, 'a', off)).toBeNull()
    expect(dashArrow(scanDoc('a -'), 3, 3, ' ', off)).toBeNull()
  })
  it('arrows off leaves inline arrows literal but still opens an arrow list', () => {
    const off = { transformArrows: false }
    expect(dashArrow(scanDoc('a -'), 3, 3, '>', off)).toBeNull()
    expect(dashArrow(scanDoc('<'), 1, 1, '-', off)).toBeNull()
    expect(apply('\t-', dashArrow(scanDoc('\t-'), 2, 2, '>', off)!)).toBe('\t→')
    expect(apply('> -', dashArrow(scanDoc('> -'), 3, 3, '>', off)!)).toBe('> →')
  })
  it('-> writes an arrow at a line’s start in a Markdown code block, and nowhere else in code', () => {
    for (const [doc, written] of [
      ['```md\n-\n```', '```md\n→\n```'],
      ['  ```md\n  -\n  ```', '  ```md\n  →\n  ```'],
    ]) {
      const end = doc.lastIndexOf('\n')
      expect(apply(doc, dashArrow(scanDoc(doc), end, end, '>')!)).toBe(written)
    }
    for (const doc of [
      '```md\nx -\n```',
      '```md\n- -\n```',
      '```md diff\n-\n```',
      '```js\n-\n```',
      '```\n-\n```',
    ]) {
      const end = doc.lastIndexOf('\n')
      expect(dashArrow(scanDoc(doc), end, end, '>')).toBeNull()
    }
  })
})

describe('ellipsis', () => {
  it('the third dot becomes an ellipsis', () => {
    const e = ellipsis(scanDoc('so..'), 4, 4, '.')!
    expect(apply('so..', e)).toBe('so…')
    expect(e.selection).toBe(3)
  })
  it('stays literal past three dots, in code, and when off', () => {
    expect(ellipsis(scanDoc('...'), 3, 3, '.')).toBeNull()
    expect(ellipsis(scanDoc('```\n..\n```'), 6, 6, '.')).toBeNull()
    expect(ellipsis(scanDoc('`a..`'), 4, 4, '.')).toBeNull()
    expect(dashArrow(scanDoc('`--`'), 3, 3, 'x')).toBeNull()
    expect(ellipsis(scanDoc('..'), 2, 2, '.', { transformEllipses: false })).toBeNull()
  })
})

describe('equations', () => {
  it('each pair resolves to its glyph', () => {
    const cases: [string, string, string][] = [
      ['a >', '=', 'a ≥'],
      ['a <', '=', 'a ≤'],
      ['a !', '=', 'a ≠'],
      ['a /', '=', 'a ≠'],
      ['a =', '/', 'a ≠'],
      ['a +', '-', 'a ±'],
      ['a -', '+', 'a ±'],
      ['a ~', '=', 'a ≈'],
      ['a =', '~', 'a ≈'],
    ]
    for (const [doc, ch, out] of cases)
      expect(apply(doc, equations(scanDoc(doc), doc.length, doc.length, ch)!)).toBe(out)
  })
  it('stays literal after a doubled character, in code or math, and when off', () => {
    expect(equations(scanDoc('=='), 2, 2, '/')).toBeNull()
    expect(equations(scanDoc('PATH='), 5, 5, '/')).toBeNull()
    expect(equations(scanDoc('`a >`'), 4, 4, '=')).toBeNull()
    expect(equations(scanDoc('$$\na >\n$$'), 6, 6, '=')).toBeNull()
    expect(equations(scanDoc('a >'), 3, 3, '=', { transformEquations: false })).toBeNull()
  })
})

describe('punctuation', () => {
  const on = { transformPunctuation: true }
  it('a pair resolves to its glyph as its second mark lands', () => {
    const cases: [string, string, string][] = [
      ['a!', '!', 'a‼'],
      ['a?', '?', 'a⁇'],
      ['a?', '!', 'a⁈'],
      ['a!', '?', 'a⁉'],
      ['a |', '|', 'a ‖'],
    ]
    for (const [doc, ch, out] of cases) {
      const e = punctuation(scanDoc(doc), doc.length, doc.length, ch, on)!
      expect(apply(doc, e)).toBe(out)
      expect(e.selection).toBe(doc.length)
    }
  })
  it('a third mark expands the glyph back, and a longer run stays literal', () => {
    const e = punctuation(scanDoc('a⁇'), 2, 2, '?', on)!
    expect(apply('a⁇', e)).toBe('a???')
    expect(e.selection).toBe(4)
    expect(apply('a‼', punctuation(scanDoc('a‼'), 2, 2, '?', on)!)).toBe('a!!?')
    expect(punctuation(scanDoc('a‖'), 2, 2, '!', on)).toBeNull()
    expect(punctuation(scanDoc('a???'), 4, 4, '?', on)).toBeNull()
  })
  it('code, math, and the default leave it literal', () => {
    expect(punctuation(scanDoc('`a!`'), 3, 3, '!', on)).toBeNull()
    expect(punctuation(scanDoc('$$\na |\n$$'), 6, 6, '|', on)).toBeNull()
    expect(punctuation(scanDoc('a!'), 2, 2, '!')).toBeNull()
  })
  it('a third mark stays literal in code', () => {
    for (const doc of ['```js\na‼\n```', '```md\na‼\n```']) {
      const end = doc.lastIndexOf('\n')
      expect(punctuation(scanDoc(doc), end, end, '!', on)).toBeNull()
    }
  })
  it('a pipe pair opening a line or following a pipe stays literal', () => {
    expect(punctuation(scanDoc('|'), 1, 1, '|', on)).toBeNull()
    expect(punctuation(scanDoc('> |'), 3, 3, '|', on)).toBeNull()
    expect(punctuation(scanDoc('| a |'), 5, 5, '|', on)).toBeNull()
  })
})

describe('sections and bullets', () => {
  it('a second hash away from a line start becomes a section sign', () => {
    const on = { transformSections: true }
    const e = sectionSign(scanDoc('a #'), 3, 3, '#', on)!
    expect(apply('a #', e)).toBe('a §')
    expect(e.selection).toBe(3)
  })
  it('a heading, a bracket, a link destination, a third hash, code, and the default leave it literal', () => {
    const on = { transformSections: true }
    expect(sectionSign(scanDoc('#'), 1, 1, '#', on)).toBeNull()
    expect(sectionSign(scanDoc('> #'), 3, 3, '#', on)).toBeNull()
    expect(sectionSign(scanDoc('a ##'), 4, 4, '#', on)).toBeNull()
    expect(sectionSign(scanDoc('a [^b#'), 6, 6, '#', on)).toBeNull()
    expect(sectionSign(scanDoc('[a](Page#)'), 9, 9, '#', on)).toBeNull()
    expect(sectionSign(scanDoc('`a #`'), 4, 4, '#', on)).toBeNull()
    expect(sectionSign(scanDoc('a #'), 3, 3, '#')).toBeNull()
  })
  it('a spaced caret becomes a bullet', () => {
    const on = { transformBullets: true }
    const e = bullet(scanDoc('a ^'), 3, 3, ' ', on)!
    expect(apply('a ^', e)).toBe('a • ')
    expect(e.selection).toBe(4)
  })
  it('a citation label, an attached caret, a bare line, code, and the default leave it literal', () => {
    const on = { transformBullets: true }
    expect(bullet(scanDoc('a [^b'), 5, 5, ' ', on)).toBeNull()
    expect(bullet(scanDoc('x^'), 2, 2, ' ', on)).toBeNull()
    expect(bullet(scanDoc('^'), 1, 1, ' ', on)).toBeNull()
    expect(bullet(scanDoc(' ^'), 2, 2, ' ', on)).toBeNull()
    expect(bullet(scanDoc('> ^'), 3, 3, ' ', on)).toBeNull()
    expect(bullet(scanDoc('`a ^`'), 4, 4, ' ', on)).toBeNull()
    expect(bullet(scanDoc('a ^'), 3, 3, ' ')).toBeNull()
  })
  it('the en dash keeps the spaced hyphen', () => {
    expect(apply('a -', dashArrow(scanDoc('a -'), 3, 3, ' ', { transformBullets: true })!)).toBe(
      'a – ',
    )
  })
})

describe('headingHash', () => {
  it("a § typed in a wikilink's title half writes #", () => {
    const doc = '[[Page]]'
    const scan = scanDoc(doc)
    expect(headingHash(scan, 6, 6, '§')).toEqual({ from: 6, to: 6, insert: '#', selection: 7 })
  })

  it('a § typed in the alias half or in the heading stays §', () => {
    for (const [doc, at] of [
      ['[[Page|al]]', 9],
      ['[[Page#Se]]', 9],
    ] as const)
      expect(headingHash(scanDoc(doc), at, at, '§')).toBeNull()
  })

  it("a § typed in an embed's title writes #, since an embed is a connection", () => {
    expect(headingHash(scanDoc('![[Page]]'), 7, 7, '§')).toMatchObject({ insert: '#' })
    expect(headingHash(scanDoc('![[]]'), 3, 3, '§')).toMatchObject({ insert: '#' })
  })

  it('a § typed in prose does nothing', () => {
    const doc = 'plain prose '
    const scan = scanDoc(doc)
    expect(headingHash(scan, doc.length, doc.length, '§')).toBeNull()
  })

  it('a § typed inside a code span inside a link does nothing', () => {
    const doc = '[[`abc`]]'
    const scan = scanDoc(doc)
    expect(headingHash(scan, 4, 4, '§')).toBeNull()
  })

  it('a connection code touches is text, so a § anywhere in it stays', () => {
    const scan = scanDoc('[[`Page`]]')
    expect(headingHash(scan, 7, 7, '§')).toBeNull()
    expect(headingHash(scan, 8, 8, '§')).toBeNull()
    expect(headingHash(scanDoc('x `[[A`]] y'), 7, 7, '§')).toBeNull()
  })

  it('an empty title, [[ then §, is the title half', () => {
    expect(headingHash(scanDoc('[[]]'), 2, 2, '§')).toEqual({
      from: 2,
      to: 2,
      insert: '#',
      selection: 3,
    })
  })

  it('an unclosed title, [[Pa then §, is the title half', () => {
    expect(headingHash(scanDoc('[[Pa'), 4, 4, '§')).toMatchObject({ insert: '#' })
  })

  it('a § typed over a selection inside the title replaces it with #', () => {
    expect(headingHash(scanDoc('[[Alpha]]'), 2, 7, '§')).toEqual({
      from: 2,
      to: 7,
      insert: '#',
      selection: 3,
    })
    expect(headingHash(scanDoc('[[Alpha]] x'), 2, 10, '§')).toBeNull()
  })

  it("a § typed in a markdown link's destination writes #, complete or still open", () => {
    for (const [doc, at] of [
      ['[a](Page)', 8],
      ['[a]()', 4],
      ['[a](Pa', 6],
      ['[a](dir/Page)', 12],
    ] as const)
      expect(headingHash(scanDoc(doc), at, at, '§')).toEqual({
        from: at,
        to: at,
        insert: '#',
        selection: at + 1,
      })
  })

  it('a § typed in the label, in the fragment, or in an address stays §', () => {
    for (const [doc, at] of [
      ['[al](Page)', 2],
      ['[a](Page#Se)', 11],
      ['[a](https://x.com)', 17],
    ] as const)
      expect(headingHash(scanDoc(doc), at, at, '§')).toBeNull()
  })

  it('a selection reaching past the destination stays §', () => {
    expect(headingHash(scanDoc('[a](Page) x'), 5, 11, '§')).toBeNull()
  })
  it('a § typed in a destination flush against a following link is the destination', () => {
    expect(headingHash(scanDoc('[x](Pa[[B]]'), 6, 6, '§')).toMatchObject({ insert: '#' })
  })
})

describe('callout and exit settings', () => {
  it('callout shorthand follows its setting', () => {
    expect(calloutShorthand(scanDoc('|'), 1, 1, '|', { transformCallouts: false })).toBeNull()
  })
  it('exit on enter follows its setting', () => {
    expect(closeConstructOnEnter(scanDoc('[]'), 1, 1, { exitPairsOnEnter: false })).toBeNull()
    expect(closeConstructOnShiftEnter(scanDoc('[]'), 1, 1, { exitPairsOnEnter: false })).toBeNull()
  })
})

describe('tab indent (list nesting)', () => {
  it('nests a bullet by inserting a tab at line start, caret follows', () => {
    const doc = '- a\n- item'
    const e = indentListOnTab(scanDoc(doc), doc.length, doc.length)!
    expect(apply(doc, e)).toBe('- a\n\t- item')
    expect(e.selection).toBe(doc.length + 1)
  })
  it('holds in a Markdown block indented past the item, whose lead would take the tab', () => {
    const doc = '- a\n  ```md\n- x\n- y\n  ```'
    const y = doc.indexOf('y')
    expect(indentListOnTab(scanDoc(doc), y, y)).toBeNull()
  })
  it('holds on the first of its list, where no item stands above to nest under', () => {
    expect(indentListOnTab(scanDoc('- item'), 6, 6)).toBeNull()
    expect(indentListOnTab(scanDoc('- a\n\t- b'), 8, 8)).toBeNull()
    expect(indentListOnTab(scanDoc('- a\n\nplain\n- b'), 15, 15)).toBeNull()
  })
  it('counts 2 spaces as one level (4 spaces = level 2, still under the cap)', () => {
    const doc = '    - one\n    - two'
    expect(apply(doc, indentListOnTab(scanDoc(doc), doc.length, doc.length)!)).toBe(
      '    - one\n\t    - two',
    )
  })
  it('caps at the max nesting level (3 tabs → no further indent)', () => {
    const doc = '- a\n\t- b\n\t\t- c\n\t\t\t- d\n\t\t\t- deep'
    expect(indentListOnTab(scanDoc(doc), doc.length, doc.length)).toBeNull()
  })
  it('ignores non-list lines and selections', () => {
    expect(indentListOnTab(scanDoc('plain text'), 5, 5)).toBeNull()
    expect(indentListOnTab(scanDoc('- item'), 2, 4)).toBeNull()
  })
  it('takes the marker of the list it joins, read past what nests under it', () => {
    const first = '- [x] a\n- [ ] \n\t- kid'
    const caret = first.indexOf('\n\t')
    const e = indentListOnTab(scanDoc(first), caret, caret)!
    expect(apply(first, e)).toBe('- [x] a\n\t- [ ] \n\t\t- kid')
    expect(e.selection).toBe('- [x] a\n\t- [ ] '.length)
    const last = '- a\n\t+ kid\n- [x] done'
    expect(apply(last, indentListOnTab(scanDoc(last), last.length, last.length)!)).toBe(
      '- a\n\t+ kid\n\t+ done',
    )
    const between = '- a\n\t→ up\n- b\n\t- [ ] down'
    const b = between.indexOf('b')
    expect(apply(between, indentListOnTab(scanDoc(between), b, b)!)).toBe(
      '- a\n\t→ up\n\t→ b\n\t\t- [ ] down',
    )
  })
  it('carries what nests under the item, each line taking the item\u2019s new indent for its old', () => {
    const tab = (doc: string, word: string): string => {
      const pos = doc.indexOf(word)
      return apply(doc, indentListOnTab(scanDoc(doc), pos, pos)!)
    }
    expect(tab('- a\n- b\n  wrapped\n\t- c\n- d', 'b')).toBe(
      '- a\n\t- b\n\t  wrapped\n\t\t- c\n- d',
    )
    expect(tab('- a\n- b\n  ```js\n  x\n  ```', 'b')).toBe('- a\n\t- b\n\t  ```js\n\t  x\n\t  ```')
    expect(tab('> - a\n> - b\n> \t- c', 'b')).toBe('> - a\n> \t- b\n> \t\t- c')
    expect(tab('- a\n  - p\n  - b\n\t\t- c', 'b')).toBe('- a\n  - p\n\t  - b\n\t  \t- c')
    expect(tab('- a\n- b\n  > q', 'b')).toBe('- a\n\t- b\n\t  > q')
  })
  it('holds where an item it carries stands at the max nesting level', () => {
    const doc = '- a\n- b\n\t- c\n\t\t- d\n\t\t\t- e'
    const b = doc.indexOf('b')
    expect(indentListOnTab(scanDoc(doc), b, b)).toBeNull()
  })
  it('keeps its marker alone at its new level, and its check among tasks', () => {
    const alone = '- a\n- [x] b'
    expect(apply(alone, indentListOnTab(scanDoc(alone), alone.length, alone.length)!)).toBe(
      '- a\n\t- [x] b',
    )
    const tasks = '- a\n\t- [ ] kid\n- [x] b'
    expect(apply(tasks, indentListOnTab(scanDoc(tasks), tasks.length, tasks.length)!)).toBe(
      '- a\n\t- [ ] kid\n\t- [x] b',
    )
  })
})

describe('blockquote continuation (Enter)', () => {
  it('continues a quote with the same prefix', () => {
    const doc = '> quote'
    expect(apply(doc, continueBlockquoteOnEnter(scanDoc(doc), doc.length, doc.length)!)).toBe(
      '> quote\n> ',
    )
  })
  it('preserves nesting depth', () => {
    const doc = '>> deep'
    expect(apply(doc, continueBlockquoteOnEnter(scanDoc(doc), doc.length, doc.length)!)).toBe(
      '>> deep\n>> ',
    )
  })
  it('falls through when the caret is in the marker, or on a non-quote line', () => {
    expect(continueBlockquoteOnEnter(scanDoc('> q'), 1, 1)).toBeNull()
    expect(continueBlockquoteOnEnter(scanDoc('plain'), 5, 5)).toBeNull()
  })
  it('keeps a blank line in a quoted code block, so the fence still reads', () => {
    const doc = '> ```md\n> \n> ```'
    const out = apply(doc, continueBlockquoteOnEnter(scanDoc(doc), 10, 10)!)
    expect(out).toBe('> ```md\n> \n> \n> ```')
    expect(scanDoc(out).fences[2]?.role).toBe('content')
  })
  it('leaves a `>` glued to its text as prose, in its own paragraph or a quote’s', () => {
    for (const doc of ['>run this', 'para\n>x', '> [!note] head\n>body', '> quote\n>lazy'])
      expect(continueBlockquoteOnEnter(scanDoc(doc), doc.length, doc.length)).toBeNull()
  })
})

describe('callout shorthand (||)', () => {
  it('expands `||` at line start to the callout head + a trailing exit line at doc end', () => {
    const doc = '|'
    expect(apply(doc, calloutShorthand(scanDoc(doc), 1, 1, '|')!)).toBe('> [!callout] \n')
  })
  it('reuses an existing following line as the exit target (no extra newline)', () => {
    const doc = '|\nafter'
    expect(apply(doc, calloutShorthand(scanDoc(doc), 1, 1, '|')!)).toBe('> [!callout] \nafter')
  })
  it('only fires on a bare `|` alone on the line (never mid-line / inside a table)', () => {
    expect(calloutShorthand(scanDoc('a |'), 3, 3, '|')).toBeNull()
    expect(calloutShorthand(scanDoc('| x '), 4, 4, '|')).toBeNull()
  })
  it('stays literal in code', () => {
    for (const doc of ['```js\n|\n```', '```md\n|\n```']) {
      const end = doc.lastIndexOf('\n')
      expect(calloutShorthand(scanDoc(doc), end, end, '|')).toBeNull()
    }
  })
  it('stays literal in display math, as `-[] ` does, and both transform in an HTML block', () => {
    const typed = (doc: string, at = doc.lastIndexOf('\n')) => ({
      callout: calloutShorthand(scanDoc(doc), at, at, '|'),
      box: canonicalizeCheckbox(scanDoc(doc), at, at, ' '),
    })
    expect(typed('$$\n|\n$$').callout).toBeNull()
    expect(typed('$$\n-[]\n$$').box).toBeNull()
    expect(typed('<div>\n|\n</div>').callout).not.toBeNull()
    expect(typed('<div>\n-[]\n</div>').box).not.toBeNull()
  })
  it('preserves content already on the line (||ab → callout with "ab" body, no trailing line)', () => {
    const doc = '|ab'
    expect(apply(doc, calloutShorthand(scanDoc(doc), 1, 1, '|')!)).toBe('> [!callout] ab')
  })
  it('separates from a callout directly above with a blank line (no touching boxes / merged run)', () => {
    const doc = '> [!callout] first\n|'
    expect(apply(doc, calloutShorthand(scanDoc(doc), 20, 20, '|')!)).toBe(
      '> [!callout] first\n\n> [!callout] \n',
    )
  })
})

describe('dash auto-format is prefix-aware', () => {
  it('does NOT convert a `- ` bullet into an en-dash inside a quote/callout', () => {
    const doc = '> -'
    expect(dashArrow(scanDoc(doc), 3, 3, ' ')).toBeNull()
  })
  it('still converts a real ` - ` range inside a callout (prose before the dash)', () => {
    const doc = '> [!callout] Mon -'
    expect(apply(doc, dashArrow(scanDoc(doc), doc.length, doc.length, ' ')!)).toBe(
      '> [!callout] Mon – ',
    )
  })
})

describe('shift+enter', () => {
  it('exits with a plain newline outside a callout', () => {
    expect(shiftEnterEdit(scanDoc('hello'), 5, 5).insert).toBe('\n')
  })
  it('stays in the box (continues the `>` prefix) inside a callout', () => {
    const doc = '> [!callout] hi'
    expect(shiftEnterEdit(scanDoc(doc), doc.length, doc.length).insert).toBe('\n> ')
  })
  it('with a selection inside a callout still keeps the box prefix (no run-splitting plain newline)', () => {
    const doc = '> [!callout] head\n> abcXYZdef'
    const a = doc.indexOf('XYZ')
    const e = a + 3
    expect(apply(doc, shiftEnterEdit(scanDoc(doc), a, e))).toBe('> [!callout] head\n> abc\n> def')
  })
  it('inside a fence, keeps the fence’s quote or list indent, and leaves a diff line’s sign behind', () => {
    const quoted = '> ```diff\n> +foobar\n> ```'
    const at = quoted.indexOf('bar')
    expect(apply(quoted, shiftEnterEdit(scanDoc(quoted), at, at))).toBe(
      '> ```diff\n> +foo\n> bar\n> ```',
    )
    const listed = '- item\n  ```js\n  ab\n  ```'
    const b = listed.indexOf('ab') + 1
    expect(apply(listed, shiftEnterEdit(scanDoc(listed), b, b))).toBe(
      '- item\n  ```js\n  a\n  b\n  ```',
    )
  })
  it('a selection STRADDLING the box edge falls back to plain newline (no outside text pulled in)', () => {
    const doc = '> [!callout] body here\nplain below line'
    const a = doc.indexOf('body here')
    const e = doc.indexOf('below')
    expect(apply(doc, shiftEnterEdit(scanDoc(doc), a, e))).toBe('> [!callout] \nbelow line')
  })
})

describe('nested list behavior inside a callout', () => {
  const callout = (body: string): string => `> [!callout] head\n${body}`
  it('Enter continues a bullet inside the box (keeps the `>` prefix)', () => {
    const doc = callout('> - item')
    expect(apply(doc, continueListOnEnter(scanDoc(doc), doc.length, doc.length)!)).toBe(
      callout('> - item\n> - '),
    )
  })
  it('Enter continues + renumbers an ordered list inside the box', () => {
    const doc = callout('> 1. a')
    expect(apply(doc, continueListOnEnter(scanDoc(doc), doc.length, doc.length)!)).toBe(
      callout('> 1. a\n> 2. '),
    )
  })
  it('Tab indents the inner list after the prefix, not before the `>`', () => {
    const doc = callout('> - a\n> - item')
    expect(apply(doc, indentListOnTab(scanDoc(doc), doc.length, doc.length)!)).toBe(
      callout('> - a\n> \t- item'),
    )
  })
  it('backspace takes the inner marker, or steps an indented item out, and keeps the box', () => {
    const doc = callout('> - x')
    const contentStart = doc.length - 1
    expect(apply(doc, smartBackspace(scanDoc(doc), contentStart, contentStart)!)).toBe(
      callout('> x'),
    )
    for (const [body, after] of [
      ['> \t- x', '> - x'],
      ['> - p\n> \t- x', '> - p\n> - x'],
    ]) {
      const nested = callout(body)
      const x = nested.length - 1
      expect(apply(nested, smartBackspace(scanDoc(nested), x, x)!)).toBe(callout(after))
    }
  })
  it('backspace at a plain body line-start joins up rather than stripping the `>`', () => {
    const doc = '> [!callout] head\n> body'
    const contentStart = doc.indexOf('body')
    expect(apply(doc, smartBackspace(scanDoc(doc), contentStart, contentStart)!)).toBe(
      '> [!callout] headbody',
    )
  })
  it('backspace at the head content-start removes the whole callout marker', () => {
    const doc = '> [!callout] head'
    const cs = '> [!callout] '.length
    expect(apply(doc, smartBackspace(scanDoc(doc), cs, cs)!)).toBe('head')
  })
  it('backspace from INSIDE the hidden tag also removes the whole callout (no char-by-char corruption)', () => {
    const doc = '> [!callout] head'
    expect(apply(doc, smartBackspace(scanDoc(doc), 5, 5)!)).toBe('head')
  })
  it('-[]+space canonicalizes to GFM behind the prefix', () => {
    const doc = '> [!callout] head\n> -[]'
    const r = canonicalizeCheckbox(scanDoc(doc), doc.length, doc.length, ' ')!
    expect(apply(doc, r)).toBe('> [!callout] head\n> - [ ] ')
  })
})

describe('slotAt', () => {
  const doc = 'intro\na [[Page#Head|al]] [x](Dest) b'
  const scan = scanDoc(doc)
  const at = (rel: number) => slotAt(scan, 6 + rel)

  it('answers the link, the slot holding the caret, and the line start', () => {
    expect(at(5)).toMatchObject({ part: 'title', from: 6, link: { full: [2, 18] } })
    expect(at(10)?.part).toBe('heading')
    expect(at(15)?.part).toBe('shown')
    expect(at(20)).toMatchObject({ part: 'shown', link: { syntax: 'markdown' } })
    expect(at(24)).toMatchObject({ part: 'title', link: { syntax: 'markdown' } })
  })
  it('a boundary between two slots answers the earlier slot', () => {
    expect(at(8)?.part).toBe('title')
  })
  it('answers nothing in code or just past a closer', () => {
    expect(slotAt(scanDoc('a `[[A|b]]` c'), 7)).toBeNull()
    expect(at(18)).toBeNull()
  })
})

describe('openLinkAt', () => {
  it('reads a [[ just typed as the empty opener', () => {
    expect(openLinkAt(scanDoc('x [['), 4)).toMatchObject({
      syntax: 'wiki',
      full: [2, 4],
      title: [4, 4],
      heading: null,
      shown: null,
    })
  })

  it('reads an unclosed link as the link it would be once closed, its slot cut back to the caret', () => {
    expect(openLinkAt(scanDoc('see [[Al'), 8)).toMatchObject({ full: [4, 8], title: [6, 8] })
    expect(openLinkAt(scanDoc('[[A#'), 4)).toMatchObject({ title: [2, 3], heading: [4, 4] })
    expect(openLinkAt(scanDoc('[x]('), 4)).toMatchObject({
      syntax: 'markdown',
      full: [0, 4],
      title: [4, 4],
      shown: [1, 2],
    })
  })

  it('reads a written link whose slot at the caret was emptied whole, that slot empty', () => {
    expect(openLinkAt(scanDoc('[[|Mine]] x'), 2)).toMatchObject({
      syntax: 'wiki',
      full: [0, 9],
      title: [2, 2],
      shown: [3, 7],
    })
    expect(openLinkAt(scanDoc('[x]() y'), 4)).toMatchObject({
      syntax: 'markdown',
      full: [0, 5],
      title: [4, 4],
      shown: [1, 2],
    })
    expect(openLinkAt(scanDoc('[]()'), 3)).toMatchObject({
      full: [0, 4],
      title: [3, 3],
      shown: [1, 1],
    })
  })

  it('reads a [[ typed before a written link on its line as the open link alone', () => {
    expect(openLinkAt(scanDoc('x [[ y [[B]]'), 4)).toMatchObject({
      syntax: 'wiki',
      full: [2, 4],
      title: [4, 4],
    })
  })

  it('reads nothing past a closed connection or where the document’s code holds the opener', () => {
    expect(openLinkAt(scanDoc('[[A]] b'), 6)).toBeNull()
    expect(openLinkAt(scanDoc('```\n[[A\n```'), 7)).toBeNull()
    expect(openLinkAt(scanDoc('`[[Al` b'), 5)).toBeNull()
    expect(openLinkAt(scanDoc('a ` [[Al'), 8)).toBeNull()
    expect(openLinkAt(scanDoc('a `x` [[Al'), 10)).toMatchObject({ title: [8, 10] })
  })
})

describe('linkAt', () => {
  it('holds the caret from past its opener through its closer, so the boundary between two abutting links belongs to the first', () => {
    expect(linkAt(scanDoc('[[A]][[B]]'), 5)?.full).toEqual([0, 5])
    expect(linkAt(scanDoc('x [[A]]'), 2)).toBeNull()
  })
})

describe('linkWithin', () => {
  it('finds a link lying wholly inside the range', () => {
    expect(linkWithin(scanDoc('a [[B|C]] x'), 2, 11)).toEqual({ start: 2, text: '[[B|C]]' })
  })
})

describe('a diff line’s sign', () => {
  const doc = '```diff\n+a\nplain\n> x\n```\n> ```diff\n> -q\n> ```'
  const scan = scanDoc(doc)
  const typed = (e: { from: number; to: number; insert: string }) =>
    doc.slice(0, e.from) + e.insert + doc.slice(e.to)

  it('typed in the margin, stands in for the other one there, and repeats nothing', () => {
    const e = marginSign(scan, doc.indexOf('+a') + 1, '-')!
    expect(typed(e)).toContain('\n-a\n')
    expect(e.selection).toBe(doc.indexOf('+a') + 1)
    expect(marginSign(scan, doc.indexOf('+a') + 1, '+')).toBeNull()
  })
  it('typed in the margin of a line without one, becomes its sign', () => {
    const e = marginSign(scan, doc.indexOf('plain'), '+')!
    expect(typed(e)).toContain('\n+plain\n')
    expect(e.selection).toBe(doc.indexOf('plain') + 1)
  })
})
