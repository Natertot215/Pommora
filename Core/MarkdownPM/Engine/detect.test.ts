import { describe, it, expect } from 'vitest'
import { markdownLink } from '../../Connections/links'
import { tokenize } from './tokens'
import { scanDoc } from './docScan'
import { isBlockquoteLine, lineStartAt, quoteDepthOf } from './markdownCode'
import {
  blockEmbedLines,
  loneEmbedTitle,
  loneWebpageEmbed,
  isThematicBreakLine,
  isHeadingLine,
  isInlineMathContent,
  parseListMarker,
  indentLevel,
  calloutHeadPrefixLen,
  lineMarker,
  scanFencedCode,
  splitWithOffsets,
} from './detect'
import { pageLinkPattern } from '../../Connections/connections'

describe('thematic break (HR)', () => {
  it('treats ---, ***, ___ as HR; rejects too-short / list lines', () => {
    expect(isThematicBreakLine('---')).toBe(true)
    expect(isThematicBreakLine('***')).toBe(true)
    expect(isThematicBreakLine('___')).toBe(true)
    expect(isThematicBreakLine('--')).toBe(false)
    expect(isThematicBreakLine('- a')).toBe(false)
  })
})

describe('heading', () => {
  it('needs 1-6 # then a space or EOL, ≤3 leading spaces', () => {
    expect(isHeadingLine('# H')).toBe(true)
    expect(isHeadingLine('###### H')).toBe(true)
    expect(isHeadingLine('   # H')).toBe(true)
    expect(isHeadingLine('#H')).toBe(false)
    expect(isHeadingLine('####### H')).toBe(false)
    expect(isHeadingLine('    # H')).toBe(false)
  })
})

describe('parseListMarker (single marker source)', () => {
  it('bullet: ranges + level (2 spaces = 1 level)', () => {
    expect(parseListMarker('  - x')).toEqual({
      kind: 'bullet',
      level: 1,
      markerStart: 2,
      markerEnd: 3,
      contentStart: 4,
    })
  })
  it('ordered: digits + marker spans through the dot', () => {
    expect(parseListMarker('12. y')).toEqual({
      kind: 'ordered',
      ordinal: '12',
      level: 0,
      markerStart: 0,
      markerEnd: 3,
      contentStart: 4,
    })
  })
  it('alphabetical: one uppercase letter + dot; lowercase stays prose', () => {
    expect(parseListMarker('B. y')).toEqual({
      kind: 'alphabetical',
      ordinal: 'B',
      level: 0,
      markerStart: 0,
      markerEnd: 2,
      contentStart: 3,
    })
    expect(parseListMarker('b. y')).toBeNull()
    expect(parseListMarker('AB. y')).toBeNull()
  })
  it('checkbox: bracket span + checked, markerEnd at the bracket end', () => {
    expect(parseListMarker('- [x] done')).toEqual({
      kind: 'checkbox',
      level: 0,
      markerStart: 0,
      markerEnd: 5,
      contentStart: 6,
      boxStart: 2,
      checked: true,
    })
  })
  it('a box reads only after a bullet and its space, and only holding a space or an x', () => {
    const read = (line: string) => {
      const lm = parseListMarker(line)
      return lm && [lm.kind, lm.contentStart]
    }
    expect(read('- [ ] a')).toEqual(['checkbox', 6])
    expect(read('+ [x] a')).toEqual(['checkbox', 6])
    expect(read('- [] x')).toEqual(['bullet', 2])
    expect(read('1. [ ] a')).toEqual(['ordered', 3])
    expect(read('2. [x] foo')).toEqual(['ordered', 3])
    expect(read('→ [ ] a')).toEqual(['arrow', 2])
  })
  it('a box with no space ahead of it reads as plain text', () => {
    for (const line of ['-[] x', '-[ ] x', '-[x] x', '1.[ ] a'])
      expect(parseListMarker(line)).toBeNull()
  })
  it('only `-` and `+` bullet: `*` and `•` are prose, checkbox included', () => {
    expect(parseListMarker('- a')!.kind).toBe('bullet')
    expect(parseListMarker('+ a')!.kind).toBe('bullet')
    expect(parseListMarker('* a')).toBeNull()
    expect(parseListMarker('• a')).toBeNull()
    expect(parseListMarker('* [ ] a')).toBeNull()
    expect(parseListMarker('1) a')).toBeNull()
  })
  it('arrow: `→ ` is a list marker (the glyph IS the marker), nesting via indent', () => {
    expect(parseListMarker('→ go')).toEqual({
      kind: 'arrow',
      level: 0,
      markerStart: 0,
      markerEnd: 1,
      contentStart: 2,
    })
    expect(parseListMarker('\t→ nested')!.level).toBe(1)
    expect(parseListMarker('\t→ a')?.kind).toBe('arrow')
  })
  it('returns null for non-list lines and markers with no trailing space', () => {
    expect(parseListMarker('plain')).toBeNull()
    expect(parseListMarker('-[x]done')).toBeNull()
    expect(parseListMarker('→go')).toBeNull()
  })
  it('a line of spaced dashes is a divider, not a bullet', () => {
    expect(parseListMarker('- - -')).toBeNull()
    expect(parseListMarker('  -  -  -')).toBeNull()
    expect(parseListMarker('- - x')!.kind).toBe('bullet')
  })
  it('indentLevel: tabs + ⌊spaces/2⌋, capped at the max', () => {
    expect(indentLevel('')).toBe(0)
    expect(indentLevel('    ')).toBe(2)
    expect(indentLevel('\t\t\t\t')).toBe(3)
  })
  it('takes a code block\u2019s indent off its lines by width, so a tab stands for the opener\u2019s two spaces', () => {
    const levels = (doc: string) => scanDoc(doc).markers.map((m) => m?.level ?? null)
    expect(levels('  ```md\n\t- p\n\t- q\n\t\t- r\n  ```')).toEqual([null, 0, 0, 1, null])
    expect(levels('  ```md\n  - p\n  - q\n    - r\n  ```')).toEqual([null, 0, 0, 1, null])
  })
  it('reads an item whatever ends its line, a carriage return or a line separator included', () => {
    expect(parseListMarker('- a\r')?.kind).toBe('bullet')
    expect(parseListMarker('- x\u2028y')?.kind).toBe('bullet')
  })
  it('reads up to nine digits as an ordinal, as standard Markdown does', () => {
    expect(parseListMarker('123456789. a')?.kind).toBe('ordered')
    expect(parseListMarker('1234567890. a')).toBeNull()
  })
})

describe('blockquote', () => {
  it('needs > then a space/tab, or the line end (>a does not activate)', () => {
    expect(isBlockquoteLine('> a')).toBe(true)
    expect(isBlockquoteLine('>a')).toBe(false)
  })

  it('a bare > is the blank line inside a quote', () => {
    expect(isBlockquoteLine('>')).toBe(true)
    expect(isBlockquoteLine('>>')).toBe(true)
  })

  it('nested >> activates', () => {
    expect(isBlockquoteLine('>> a')).toBe(true)
    expect(isBlockquoteLine('>>a')).toBe(false)
  })

  it('four columns of indent read as indented code', () => {
    expect(isBlockquoteLine('   > a')).toBe(true)
    expect(isBlockquoteLine('    > a')).toBe(false)
    expect(isBlockquoteLine('\t> a')).toBe(false)
  })

  it('every level needs its space: `> >a` is one level holding the prose `>a`', () => {
    expect(quoteDepthOf('> > a')).toBe(2)
    expect(quoteDepthOf('> >a')).toBe(1)
    expect(quoteDepthOf('>\r')).toBe(1)
  })
})

describe('line bounds', () => {
  it('starts the first line at 0 even where the document opens on a newline', () => {
    expect(lineStartAt('\ntext', 0)).toBe(0)
    expect(lineStartAt('\ntext', 1)).toBe(1)
    expect(lineStartAt('a\nb', 3)).toBe(2)
  })
})

describe('inline matchers (verbatim regexes)', () => {
  it('wikilink detection reuses Core/Connections, and a `!` before it is text', () => {
    expect([...'[[Page]]'.matchAll(pageLinkPattern())].map((m) => m[1])).toEqual(['Page'])
    expect([...'![[img]]'.matchAll(pageLinkPattern())].map((m) => m.index)).toEqual([1])
  })
})

describe('inline math heuristic', () => {
  it('accepts mathy / short letter content; rejects currency + prose', () => {
    expect(isInlineMathContent('x+1')).toBe(true)
    expect(isInlineMathContent('x')).toBe(true)
    expect(isInlineMathContent('5')).toBe(false)
    expect(isInlineMathContent('word')).toBe(false)
  })
})

const calloutLines = (lines: string[]): ReturnType<typeof scanDoc>['callouts'] =>
  scanDoc(lines.join('\n')).callouts

describe('callout detection', () => {
  it('marks every line of a `[!type]`-headed quote run as a callout (first/last + prefix to hide)', () => {
    const info = calloutLines(['> [!callout] hi', '> more', 'plain'])
    expect(info[0]).toEqual({ first: true, last: false, prefixEnd: '> [!callout] '.length })
    expect(info[1]).toEqual({ first: false, last: true, prefixEnd: '> '.length })
    expect(info[2]).toBeUndefined()
  })
  it('leaves a plain quote (no tag) untouched — callouts coexist with quotes', () => {
    expect(calloutLines(['> just a quote', '> still'])).toEqual([undefined, undefined])
  })
  it('per-head: two adjacent heads are TWO separate callouts, never one box with a raw tag', () => {
    const info = calloutLines(['> [!callout] a', '> [!callout] b'])
    expect(info[0]).toEqual({ first: true, last: true, prefixEnd: '> [!callout] '.length })
    expect(info[1]).toEqual({ first: true, last: true, prefixEnd: '> [!callout] '.length })
  })
  it('per-head: a tag on a non-first quote line starts a callout there (quote above stays a quote)', () => {
    const info = calloutLines(['> a normal quote', '> [!callout] now a callout', '> its body'])
    expect(info[0]).toBeUndefined()
    expect(info[1]?.first).toBe(true)
    expect(info[2]).toEqual({ first: false, last: true, prefixEnd: '> '.length })
  })
  it('calloutHeadPrefixLen measures the full `> [!type] ` head, null on a body/quote line', () => {
    expect(calloutHeadPrefixLen('> [!callout] hi')).toBe('> [!callout] '.length)
    expect(calloutHeadPrefixLen('> body')).toBeNull()
    expect(calloutHeadPrefixLen('plain')).toBeNull()
  })
})

describe('lineMarker (lists behind a quote/callout prefix)', () => {
  it('finds a bullet behind `> ` with full-line offsets', () => {
    const lm = lineMarker('> - item', undefined)!
    expect(lm.kind).toBe('bullet')
    expect(lm.markerStart).toBe(2)
    expect(lm.contentStart).toBe(4)
  })
  it('finds a checkbox behind `> ` with shifted box offsets', () => {
    expect(lineMarker('> - [x] done', undefined)).toMatchObject({
      kind: 'checkbox',
      boxStart: '> - '.length,
    })
  })
  it('matches plain parseListMarker when there is no prefix', () => {
    const lm = lineMarker('1. top', undefined)!
    expect(lm.kind).toBe('ordered')
    expect(lm.markerStart).toBe(0)
  })
  it('does NOT strip a `>` with no space after it (not a real quote — agrees with the renderer)', () => {
    expect(lineMarker('>- x', undefined)).toBeNull()
  })
  it('reads a quoted line in a Markdown code block as no item', () => {
    const { lines, fences } = scanDoc('```md\n> - x\n```')
    expect(lineMarker(lines[1], fences[1])).toBeNull()
  })
  it('reads no nesting from the lead of a block a list carries', () => {
    const { lines, fences } = scanDoc('- a\n  ```md\n  - b\n  ```')
    expect(lineMarker(lines[2], fences[2])?.level).toBe(0)
  })
})

describe('fence language capture', () => {
  const scan = (text: string) => {
    const { lines, lineStarts } = splitWithOffsets(text)
    return scanFencedCode(lines, lineStarts)
  }
  it('the info word rides the whole block; a bare fence carries none', () => {
    const typed = scan('```yaml\nkey: 1\n```')
    expect(typed[0]?.name).toBe('YAML')
    expect(typed[1]?.name).toBe('YAML')
    const bare = scan('```\nx\n```')
    expect(bare[0]?.name).toBeUndefined()
  })
  it('only the first word counts, whitespace tolerated', () => {
    expect(scan('``` json extra\n{}\n```')[0]?.name).toBe('JSON')
  })
  it('the info word rides a run of any length', () => {
    expect(scan('````yaml\nk: 1\n````')[0]?.name).toBe('YAML')
    expect(scan('`````yaml\nk: 1\n`````')[0]?.name).toBe('YAML')
  })
  it('markerEnd tracks the run, so the info word hides in its own place', () => {
    expect(scan('```yaml\nx\n```')[0]?.markerEnd).toBe(3)
    expect(scan('````yaml\nx\n````')[0]?.markerEnd).toBe(4)
    expect(scan('> `````yaml\n> x\n> `````')[0]?.markerEnd).toBe(7)
  })
})

describe('a diff fence', () => {
  const scan = (text: string) => {
    const { lines, lineStarts } = splitWithOffsets(text)
    return scanFencedCode(lines, lineStarts)
  }
  it('reads each line’s sign and the fence’s totals, which every line shares', () => {
    const f = scan(
      '```diff-ts\n--- a/x\n+++ b/x\n@@ run @@\n const a\n-let b\n+let c\n+let d\nplain\n```',
    )
    expect(f.slice(1, 9).map((l) => l?.diff)).toEqual([
      'head',
      'head',
      'head',
      'same',
      'del',
      'add',
      'add',
      undefined,
    ])
    expect(f[0]?.tally).toEqual({ add: 2, del: 1 })
    expect(f[9]?.tally).toBe(f[0]?.tally)
  })
  it('reads `~` as a changed line, which the totals leave out', () => {
    const f = scan('```diff\n~a\n=b\n+c\n```')
    expect(f.slice(1, 4).map((l) => l?.diff)).toEqual(['mod', undefined, 'add'])
    expect(f[0]?.tally).toEqual({ add: 1, del: 0 })
  })
  it('reads a lone `--- ` as a removed line', () => {
    expect(scan('```sql|diff\n--- old comment\n+select 1\n```')[1]?.diff).toBe('del')
  })
  it('reads the sign past a quote prefix', () => {
    expect(scan('> ```diff\n> +x\n> ```')[1]?.diff).toBe('add')
  })
  it('reads a diff word spaced from its language, past the info string’s first word', () => {
    const f = scan('```ts diff\n+x\n```')
    expect(f[1]?.diff).toBe('add')
    expect(f[0]?.name).toBe('TypeScript')
  })
  it('leaves a fence that names no diff without signs or totals', () => {
    const f = scan('```ts\n+x\n```')
    expect(f[1]?.diff).toBeUndefined()
    expect(f[0]?.tally).toBeUndefined()
  })
})

describe('fence run length — a longer fence holds shorter ones', () => {
  const roles = (text: string): (string | undefined)[] => {
    const { lines, lineStarts } = splitWithOffsets(text)
    return scanFencedCode(lines, lineStarts).map((f) => f?.role)
  }
  it('a ``` line inside a ````` block is content, not a close', () => {
    expect(roles('`````\na\n```\nb\n```\nc\n`````\nafter')).toEqual([
      'open',
      'content',
      'content',
      'content',
      'content',
      'content',
      'close',
      undefined,
    ])
  })
  it('an equal or longer run closes; a shorter one never does', () => {
    expect(roles('`````\na\n`````\nafter')).toEqual(['open', 'content', 'close', undefined])
    expect(roles('`````\na\n```````\nafter')).toEqual(['open', 'content', 'close', undefined])
    expect(roles('`````\na\n```\nafter')).toEqual([undefined, undefined, undefined, undefined])
  })
  it('a closer carrying an info word is content — only a bare run ends the block', () => {
    expect(roles('```\n```js\nx\n```\nafter')).toEqual([
      'open',
      'content',
      'content',
      'close',
      undefined,
    ])
  })
  it('length pairs alongside marker and quote depth, never instead of them', () => {
    expect(roles('`````\n~~~\nx\n~~~\n`````')).toEqual([
      'open',
      'content',
      'content',
      'content',
      'close',
    ])
    expect(roles('`````\n> ```\nx\n> ```\n`````')).toEqual([
      'open',
      'content',
      'content',
      'content',
      'close',
    ])
  })
  it('a backtick fence whose info string holds a backtick is prose, not a fence', () => {
    expect(roles('```a`b\nx\nafter')).toEqual([undefined, undefined, undefined])
  })
  it('a CRLF document still fences (the trailing \\r is not an info string)', () => {
    expect(roles('`````\r\na\r\n```\r\nb\r\n`````\r\nafter\r')).toEqual([
      'open',
      'content',
      'content',
      'content',
      'close',
      undefined,
    ])
  })
})

describe('the markdown-link label', () => {
  it('an escaped label tokenizes rather than producing nothing', () => {
    const doc = 'see [Notes \\[WIP\\] final](Target) end'
    const link = tokenize(doc).find((t) => t.kind === 'link')
    expect(link).toBeDefined()
    expect(doc.slice(link!.contentRange[0], link!.contentRange[1])).toBe('Notes \\[WIP\\] final')
  })

  // Obsidian shows this as a connection followed by literal parens, and a shared vault is the reason both syntaxes exist at all.
  it('a wikilink followed by parens stays a connection', () => {
    const tokens = tokenize('see [[Notes]](Target) end')
    expect(tokens.some((t) => t.kind === 'wikiLink')).toBe(true)
    expect(tokens.some((t) => t.kind === 'link')).toBe(false)
  })

  // The cap on the label group is what keeps the alternation from backtracking quadratically.
  it('a pathological bracket run completes rather than hanging', () => {
    expect(() => tokenize('['.repeat(50000))).not.toThrow()
    expect(tokenize(`[${'x'.repeat(256)}](t)`).some((t) => t.kind === 'link')).toBe(false)
  })
})

const URL = 'https://www.example.com/a/b'

describe('loneWebpageEmbed — what a webpage-embed line is', () => {
  it('reads the lone line, empty label included', () => {
    expect(loneWebpageEmbed(`![](${URL})`)).toEqual({ label: '', url: URL })
    expect(loneWebpageEmbed(`![Docs](${URL})`)).toEqual({ label: 'Docs', url: URL })
    expect(loneWebpageEmbed(`![Docs](${URL})   `)).toEqual({ label: 'Docs', url: URL })
  })

  it('unescapes the label it returns', () => {
    expect(loneWebpageEmbed(`![Notes \\[WIP\\]](${URL})`)).toEqual({
      label: 'Notes [WIP]',
      url: URL,
    })
  })

  it('requires an explicit http(s) scheme on a valid address', () => {
    for (const bad of [
      'file:///etc/hosts',
      'javascript:alert(1)',
      'mailto:a@b.com',
      'www.example.com',
      'example.com/path',
      'https://',
      'https://nodot',
    ])
      expect(loneWebpageEmbed(`![](${bad})`), bad).toBeNull()
  })

  it('refuses the degenerate and the non-lone shapes', () => {
    expect(loneWebpageEmbed('![]()')).toBeNull()
    expect(loneWebpageEmbed(`  ![](${URL})`)).toBeNull()
    expect(loneWebpageEmbed(`![](${URL}) tail`)).toBeNull()
    expect(loneWebpageEmbed(`lead ![](${URL})`)).toBeNull()
    expect(loneWebpageEmbed(`[](${URL})`)).toBeNull()
  })

  it('refuses a label whose ] is unescaped, and an unbalanced destination', () => {
    expect(loneWebpageEmbed(`![a]b](${URL})`)).toBeNull()
    expect(loneWebpageEmbed('![](https://example.com/a(b)')).toBeNull()
  })

  it('follows a destination through balanced parens', () => {
    const wiki = 'https://en.wikipedia.org/wiki/A_(b)'
    expect(loneWebpageEmbed(`![](${wiki})`)).toEqual({ label: '', url: wiki })
  })
})

describe('markdownLink behind a bang — how a webpage embed line is written', () => {
  it('writes the line the detector reads back — brackets and backslashes included', () => {
    for (const label of ['', 'Docs', 'Notes [WIP]', 'a\\b', ']]', 'Chapter [2]']) {
      const line = `!${markdownLink(URL, label)}`
      expect(loneWebpageEmbed(line), JSON.stringify(label)).toEqual({ label, url: URL })
    }
  })

  it('writes the bare form for an empty label', () => {
    expect(`!${markdownLink(URL, '')}`).toBe(`![](${URL})`)
  })
})

describe('blockEmbedLines', () => {
  const lines = splitWithOffsets
  it('claims a lone-line embed, trailing whitespace tolerated', () => {
    expect(blockEmbedLines(lines('a\n![[Foo]]  \nb'), [])).toEqual([
      { from: 2, to: 12, title: 'Foo' },
    ])
  })

  it('a leading indent is continuation context, never an embed', () => {
    expect(blockEmbedLines(lines('- item\n  ![[Foo]]'), [])).toEqual([])
    expect(blockEmbedLines(lines('  ![[Foo]]'), [])).toEqual([])
  })

  it('rejects any line carrying more than the embed', () => {
    expect(blockEmbedLines(lines('x ![[Foo]]\n![[Foo]] y\n![[A]] ![[B]]'), [])).toEqual([])
  })

  it('captures an empty title without claiming resolution', () => {
    expect(blockEmbedLines(lines('![[]]'), [])).toEqual([{ from: 0, to: 5, title: '' }])
  })

  it('excluded regions own their lines', () => {
    expect(blockEmbedLines(lines('![[A]]\n![[B]]'), [{ from: 0, to: 6 }])).toEqual([
      { from: 7, to: 13, title: 'B' },
    ])
  })
})

describe("the document scan's embed lines", () => {
  const docEmbedLines = (doc: string) => scanDoc(doc).embeds
  it('a fenced ![[…]] is code, not an embed', () => {
    expect(docEmbedLines('```\n![[Foo]]\n```')).toEqual([])
  })

  it('an ![[…]] inside display math is formula source, and cannot steal a later claim', () => {
    expect(docEmbedLines('$$\n![[Foo]]\n$$\n\n![[Foo]]')).toEqual([
      { from: 16, to: 24, title: 'Foo' },
    ])
  })

  it('a lone-line embed between blocks still claims', () => {
    expect(docEmbedLines('para\n\n![[Foo]]\n\n- item')).toEqual([{ from: 6, to: 14, title: 'Foo' }])
  })
})

describe('one title grammar across the layers', () => {
  const corpus = ['Plain', 'With Space', 'Dotted 3.5', 'ümlaut', 'a|pipe', 'brack]et', 'P#H', '']
  it('a lone embed holds whatever the connection after its `!` holds', () => {
    for (const t of corpus) expect(loneEmbedTitle(`![[${t}]] `)).toBe(t)
    expect(loneEmbedTitle(' ![[Plain]]')).toBeNull()
    expect(loneEmbedTitle('![[Plain]] x')).toBeNull()
  })
})
