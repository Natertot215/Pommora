## MarkdownPM


Pommora's Markdown editor, and the surface every Page body is written in. It behaves like a rich editor — styled headings, real bullets, rendered tables, live embeds — while the file underneath stays plain CommonMark and GFM. The syntax you type is exactly what gets saved, and everything the editor draws on top of it is presentation that never touches the disk, so a Page opened in any other Markdown tool reads as the same document. The editor also hosts the constructs Pommora adds on top of the standard: connections between pages, callouts, page and webpage embeds, and footnotes that number themselves.

### Architecture

The editor is built on CodeMirror 6, which provides the text substrate — caret, selection, IME, undo, viewport — with micromark and mdast supplying the Markdown parse behind `Engine/parser.ts`. Everything above those two layers is Pommora's and lives in `Core/MarkdownPM/`, one folder per concern: `Engine/` is the pure half — it scans each document version into a cached model of every construct (fences, tables, callouts, embeds, the citations section, the outline), re-reading only the lines around an edit, and turns that model into the marks, widgets, and caret-skip spans the view draws, with no React and no store; `Input/` holds the typing transforms, `Guards/` the transaction filters that refuse or repair an edit that would corrupt a construct, `Gestures/` the block drag and pointer work, `Links/` the clicks, menus, edits, pastes, and titles of both link kinds and the two settles — the link being written and the heading being renamed — `Citations/` the footnote apparatus, `Embeds/` the page and webpage widgets, `Menus/` the block handles and their menu panes, over models in `Core/Actions/`, `Tables/` the table widget, and `Autocomplete/` the title picker. `editorBase` in `surface.ts` assembles them into CM6 for a page, a table cell, and a value's pane or one-line field alike, and `MarkdownEditor.tsx` adds what only a page body holds, over the shared React-widget chassis in `reactWidget.ts`.

The editor takes everything it cannot know from an **EditorHost** — one object declared in `Core/MarkdownPM/api.ts` and built by `Core/Pages/editorHost.tsx`: the tiles an embed asks it to render, the alias memory and pasted-link title lookup, the settings it reads, and the glance and menu affordances. A host that leaves out `glance` simply loses that affordance, which is what lets the same editor run inside a page, a window, a tile, a Text value's pane, the one-line field a Link value or a single-line Text value is typed in, and a test harness. A page reads every block, a table cell and a value's pane lists and inline marks, and a value's one-line field inline marks alone. Appearance is `markdown-pm.css`, reading the design system's tokens through the CSS-variable bridge. Four rules hold the design together:

- **The document is the file.** The editor's document string is the page body as saved on disk, with no intermediate model or reconstruction step.
- **Display is not source.** The same bytes render differently depending on where the caret is, and the editor never tidies or normalizes what you wrote — every change to the file is one you made.
- **The editor sees only the body.** Frontmatter is split off when a page loads, held as a typed object, and re-serialized on save with any foreign keys and comments preserved. YAML never appears in the editor and can't be damaged from it.
- **Interface state stays out of the file.** Heading folds, embed tile heights, Scale factors, and similar per-machine preferences live in `nexus.db`, so the `.md` carries content and nothing else.

### Constructs

Markdown syntax in the editor is dynamic. A construct's markers — the asterisks around bold text, the hashes before a heading, the dashes of a list — appear as literal, editable text while the caret is inside it, and are hidden or replaced by styling the moment it leaves. Writing feels like editing source on the line you're on and reading a rendered page everywhere else. Each construct is recognized by `Engine/`, given its marks by the tokenizer, and drawn by the decoration layer, which emits both what is shown and which spans the caret must skip from one intent stream so the two can never disagree. The chrome the editor draws — the horizontal rule, the quote card, code fills, list glyphs — exists only on screen, while reveal is line-scoped for inline marks, headings, and the thematic break, and marker-local for list glyphs; the box constructs (blockquote and callout) keep their chrome visible at all times. A container's hidden line prefix — a quote's `>`, a callout body's, a nested code block's or list item's indent, a footnote row's label — is a span the caret never rests in: Home, a click, or an edit that would land there takes the line's visible start, one step left from that start, by character or by word, reaches the line above, and Delete at the end of the line above joins the two by their visible text.

- **Inline Marks** — Bold, italic, strikethrough, highlight, text color, inline code, links, and Connections. Each reveals with the caret, scales with the heading it sits in, and is suppressed inside code. All of them are reachable from the context menu's Format submenu, and all but text color have a ⌘ shortcut and auto-pair as you type. Bold pressed over an italic span, or italic over a bold one, replaces its markers rather than nesting. A selection's leading and trailing whitespace stays outside whatever wraps it, whether a shortcut, a typed pair, or a pasted link. A mark picked over any part of a link, or with the caret inside one, wraps the whole link.
- **Colors** — A highlight washes behind its words and a text color inks them, and both take a color from a color emoji right after the opener: `==🔴words==` highlights in red and `=🔴words=` colors the words red. A bare `==highlight==` paints in the accent, while a text color always names its color, since a bare `=…=` is prose. Every shape of a color reads the same (circle, square, diamond, or heart), and their colors are translated accordingly. Link colors within text-color changed ranges are given underlines to distinguish them from standard text. A color is written only where it reads back as that color, so a pick across lines, inside inline code, math, or a link, or over words that open on a color emoji under the accent, does nothing.
- **Headings** — H1 through H6, sized on the em scale; the menus offer Paragraph and H1–H6. A heading folds from a chevron in the gutter. One with nothing beneath it carries no chevron but still appears in the page outline, and fold state is remembered per machine in every editor showing the page.
- **Lists** — Bullets (`-` or `+`, drawn as `•`), arrows (typed `->`, drawn `→`), numbered lists, alphabetical lists (`A.` through `Z.`, restarting at `A`), and GFM checklists all share one set of behaviors. Every edit that reshapes a numbered or lettered run recounts it in the same stroke: Enter continues the run and counts on below, deleting an item closes the gap, Tab or Shift+Tab recounts both runs an item moves between, and a line the **Lists ▸** menu turns into an item takes its place in the run it joins. A nested run counts from 1 or A, a top-level run keeps the number it began at, and a blank line ends a list. Dragging an item by its glyph moves it together with its nested block, no deeper than that block has room for under the cap, and renumbers as it lands. Right-clicking a glyph offers the five types for its item's group — with **Preserve List-Level Formatting** on, the siblings sharing its type; off, the siblings and everything nested under them — as **Lists ▸** does from a caret or a selection inside one line, while the grip menu's **Format ▸** changes its whole block, a wider selection changes exactly the lines it reaches, and a triple-clicked line only its own, and a pick leaves an item already of the type alone.
- **Outliner Rails** — An optional hairline guide down each nested list run, one per ancestor level, turned on with **Outliner Lines**. It covers bullets, checklists, and alphabetical lists.
- **Inline Code** — Backticked text set in the mono family, in the code color over a tinted fill.
- **HTML** — An inline tag like `<div>` or `</span>` always shows its brackets in the syntax color and the text between them in the **HTML Tag Color**, which follows the code color until set; a bare `<>` stays prose. With **HTML Formatting** on, Markdown inside an HTML block — one opened by a tag at a line's start and running to the next blank line — reads as written, as other Markdown readers show it; off, it renders like the rest of the page. Headings, lists, quotes, footnote markers, and embeds inside a block render either way, and a table cell holds no block. With **HTML Shortcuts** on, ⌘/ comments the line as `<!-- -->`, or in the block's own language inside code, and a typed tag like `<div>` closes itself; off, the editor writes neither.
- **Blockquote** — An always-visible rounded card with an accent bar down its side. Other block constructs nest inside it at any depth. A `>` counts as a marker only when whitespace or the line's end follows it, at every depth, so `>a` stays ordinary prose.
- **Callout** — A `> [!callout]` blockquote rendered as a bordered box spanning the gutter width, typed with the `||` shorthand. Each head is detected on its own, so adjacent or pasted callouts never merge, and an invalid tag falls back to a plain quote. The caret can't reach the hidden head, and Shift+Enter keeps you inside the box.
- **Horizontal Lines** — `---`, or a spaced `- - -`, draws as a full-width rule whenever the caret is off its line. It is never read as a setext heading.
- **Connections** — `[[Title]]`, `[[Title#Heading]]`, and `[Alias](Title)` render as colored inline text keyed to how their target resolves, with an autocomplete that opens in any slot of either syntax — a title, a heading, an alias, a label, a destination, a fragment — and on a bare `§`, and a right-click menu of their own. With **In-Page Heading Resolution** set to Automatic, a bare `§Heading` in prose reaches a heading on the same page without link syntax. How they resolve, how they're styled, what the menu offers, and how renames cascade all belong to Connections.
- **Pasting** — A paste lands without the whitespace at its own edges or at the edges of the selection it replaces, in the body and a table cell alike; a paste spanning lines, a paste of whitespace alone, a paste inside code, and Paste Without Formatting land exactly as copied, with a numbered list they reshape recounting in the same undo.
- **Pasted Links** — An address with an explicit scheme, pasted anywhere in the editor, over a selection of table cells, or dropped onto the page, is written as a link rather than as bare text, in one of three forms: the whole address, its bare domain, or the site's page title. **Default Link Format** picks the form, and pasting over a one-line selection wraps that text as the link's label instead of replacing it. Pasted inside a link, an address or a copied link retargets that link, which keeps its shown text unless the paste brings its own, or **Remove Title On Link Change** is on and the link pointed somewhere as it read before the edit began. Inside a code span, a fence, or a link's `( )` still being written, the address lands as the literal text those places are made of. ⌘⇧V does the opposite of whatever ⌘V would have done.
- **The Caret** — A drawn caret with a smooth symmetric fade and a custom I-beam cursor, shared by every text surface in the app.

#### Codeblocks

A codeblock is a fenced block set in the mono family over a neutral fill, which opens once both of its fences exist. The info word after the opening fence sets its language by name, by alias, or through the extension of a file path or filename (`src/app.ts`, `\src\app.ts`), and a recognized language colors the block's syntax and inherits its indentation logic; a bare fence uses the raw Markdown color. Codeblocks also offer per-user options to show line counts as margined glyphs (hidden by default) and to have long lines scroll during active editing or hovering rather than wrap.

- **Language Tags:** Backticks always show, and when the caret is off the opening line, the info word gives way to a tag in the block's top-right corner naming the language, which also copies the block; an info word that's a path or filename puts that path in the language's place. When a language tag and its filename share a mark, the table shows one icon; otherwise, it shows the tag's mark beside the filename's.
- **Path Icons:** With **Show Path Icons** on, a path with folders is marked by a folder, and a lone filename by its file's icon — the language's own mark, its family's for data, config, and shell files, a diff file's, or a plain code file.
- **Diffs:** An info word reading `diff` or `patch`, alone or joined to a language by `-`, `/`, `\`, `|`, or a space (`diff-ts`, `ts|diff`, `diff/app.ts`), draws the block as a diff, while a dashed filename such as `patch-notes.md` reads by its extension. These display their deltas through a margin typed with `+`, `-`, or `~`, which highlights the line in green, red, or light blue respectively over the language's existing syntax colors, and their tag becomes a tally of the green and red lines.

| Language   | Formatting                                  | Icons              |
| ---------- | ------------------------------------------- | ------------------ |
| JavaScript | `js` • `javascript` • `jsx` • `mjs` • `cjs` | `brand-javascript` |
| TypeScript | `ts` • `typescript` • `tsx` • `mts` • `cts` | `brand-typescript` |
| JSON       | `json` • `jsonc`                            | `file-braces`      |
| YAML       | `yaml` • `yml`                              | `file-cog`         |
| CSS        | `css`                                       | `brand-css3`       |
| HTML       | `html` • `htm`                              | `brand-html5`      |
| Markdown   | `markdown` • `md`                           | `file-text`        |
| Swift      | `swift`                                     | `brand-swift`      |
| Python     | `python` • `py`                             | `brand-python`     |
| Go         | `go` • `golang`                             | `brand-golang`     |
| Rust       | `rust` • `rs`                               | `brand-rust`       |
| Ruby       | `ruby` • `rb`                               | `file-code-corner` |
| Java       | `java`                                      | `file-code-corner` |
| Kotlin     | `kotlin` • `kt` • `kts`                     | `file-code-corner` |
| Scala      | `scala`                                     | `file-code-corner` |
| C          | `c` • `h`                                   | `file-code-corner` |
| C++        | `cpp` • `c++` • `cc` • `cxx` • `hpp` • `hh` | `file-code-corner` |
| C#         | `csharp` • `cs` • `c#`                      | `file-code-corner` |
| Shell      | `shell` • `sh` • `bash` • `zsh`             | `terminal`         |
| PowerShell | `powershell` • `ps1`                        | `terminal`         |
| SQL        | `sql`                                       | `database`         |
| XML        | `xml` • `svg`                               | `file-code`        |
| TOML       | `toml`                                      | `file-cog`         |
| Dockerfile | `dockerfile` • `docker`                     | `brand-docker`     |
| Lua        | `lua`                                       | `file-code-corner` |
| Perl       | `perl` • `pl` • `pm`                        | `file-code-corner` |
| Haskell    | `haskell` • `hs`                            | `file-code-corner` |
| Clojure    | `clojure` • `clj` • `cljs` • `cljc` • `edn` | `file-code-corner` |
| Erlang     | `erlang` • `erl`                            | `file-code-corner` |
| Julia      | `julia` • `jl`                              | `file-code-corner` |
| R          | `r`                                         | `file-code-corner` |
| Groovy     | `groovy` • `gradle`                         | `file-code-corner` |
| Sass       | `sass` • `scss`                             | `file-code-corner` |
| Nginx      | `nginx`                                     | `file-cog`         |
| Protobuf   | `protobuf` • `proto`                        | `file-braces`      |
| CMake      | `cmake`                                     | `file-cog`         |
| Properties | `properties` • `ini`                        | `file-cog`         |

#### Typing Transforms

A handful of rewrites fire as you type, implemented in `Input/` as a high-precedence keymap and an input handler: each fires as one atomic transaction, and each is prefix-aware, so a list inside a blockquote behaves exactly like one at the top level. They only ever respond to keystrokes — pasted text is left as it was.

- **List continuation** — Enter continues a list, Tab indents an item under the one above it, with what nests under it (to a cap), Shift+Tab outdents them, and `-[]` canonicalizes to `- [ ]`.
- **Callout shorthand** — `||` becomes `> [!callout] `.
- **Sections and bullets** — `##` becomes `§` away from a line's start, where it opens a heading, and a spaced ` ^ ` following text on the line becomes `•`. Bracket content, a citation's label included, and a link's label and destination stay literal.
- **Auto-pairing** — Round, square, and curly brackets, the single emphasis and code markers, and quotes pair when the caret has whitespace, a line edge, or existing pair syntax on both sides, so nothing pairs against a character. Paired syntax types over its closing on enter, and doubled emphasis promotes to the stronger form rather than pairing again. A backtick pairs once, so three typed at a line's start are the fence being written. Backspace inside an empty pair removes both halves.
- **Enter and Shift+Enter** — Enter steps past an open construct's closer, and at the end of a lone code fence or `$$` line it adds the closer with the caret on the line between; Shift+Enter closes an open construct first, then breaks the line, keeping a code block's quote or list indent.
- **Dashes, arrows, and ellipses** — `--` becomes `—`, a spaced ` - ` becomes `–`, `->` becomes `→`, `>>` and `<<` become `»` and `«`, and `...` becomes `…`. A `>>` opening a line stays a nested blockquote, while one after a quote's `> ` converts. An arrow list's `->` converts whether or not inline arrows do.
- **Equations** — `>=` becomes `≥`, `<=` becomes `≤`, `!=`, `/=`, and `=/` become `≠`, `+-` and `-+` become `±`, and `~=` becomes `≈`. A doubled character ahead of the pair, code, math blocks, links, and URLs leave it literal.
- **Punctuation** — `!!` becomes `‼`, `??` becomes `⁇`, `?!` becomes `⁈`, `!?` becomes `⁉`, and `||` following text becomes `‖` as the second mark lands. A third mark expands the glyph back to its pair, so a longer run stays literal, as does `||` after a pipe on its line, where it's a table row being typed.
- **Whole-marker backspace** — On a marker line, Backspace removes the whole marker at once, callouts included; an indented item steps out a level first, as Shift+Tab moves it.

Settings › Pages & Writing turns each group on or off: the Transformations section holds Dashes, Arrows, Equations, Punctuation, Ellipses, Callout, Sections, and Bullets — Punctuation and the last two off by default — and the Autopairing section holds Brackets, Markers, Quotes, Wrap Selections, Delete Pairs Together, and Exit On Enter. Wrap Selections, off by default, wraps a selection in the pair character typed over it and keeps the text selected, so repeating the key steps the wrap through its cycle — markers and backticks go single, double, then unwrapped; quotes go double, single, then unwrapped; brackets go square, double square, curly, double curly, and back to square, with either quote or bracket key entering its cycle at the first step. ⌘8, ⌘', and ⌘9 wrap a single-line selection as `*`, `"`, and `(` do, and ⌘[ as `[`; emphasis and code markers wrap only a single-line selection.

### Tables

GFM pipe tables render as an editable HTML table rather than as rows of pipes: a block-replace widget drawn over the canonical GFM source, ported to React from [ckant/codemirror-markdown-tables](https://github.com/ckant/codemirror-markdown-tables) (MIT) and living in `Core/MarkdownPM/Tables/` over the pure table model in `Core/MarkdownPM/Engine/Tables/`. There, `regions.ts` finds every table in the document model and `codec.ts` translates between a cell's text and its GFM encoding, while `widget.tsx` draws the table and `Guards/tableGuard.ts` refuses edits that would corrupt the structure. GFM sets the basics — rectangular cells and per-column alignment — with Pommora's additions on top including drag-to-resize column widths kept in the delimiter row, the heading-column toggle, the structure guards, in-cell undo, and the native grip menus.

- **Cells** — The focused cell mounts a nested editor with the main editor's inline rendering; a resting cell draws the same content without one and answers a right-click on any construct without taking focus. A row that writes commits to the resting cell, while a row that needs typing, such as Rename, Edit Title, or Edit Link, enters the cell with its selection seated. ⌘Z inside a cell forwards to the page's own history. Each cell is single-line GFM — `|` is escaped, along with a `\` that would otherwise escape one, and a line break writes a `<br>` — so no keystroke or paste can split a row.
- **Lists in cells** — A cell reads the list vocabulary alongside its inline one, so items nest, reorder by their glyph, carry checkboxes, and continue on Enter, drawn the same whether the cell is resting or live. Tab and Shift+Tab nest and outdent while an item holds the caret, and Shift+Enter leaves the final item for the cell below. The list carries its own grip in that inset, which moves the block and opens the native menu on right-click, offering the list's type and Delete. Headings, fences, quotes and rules stay literal text. A cell is trimmed on both edges by GFM, so an item indented on a cell's first line settles back to the outermost level, and other Markdown tools read the whole cell as text.
- **Structure** — Because the widget replaces the source, the caret never reaches the pipes. Deleting at a table's boundary removes the entire block in a single undoable step, and tables are fenced by blank lines, so two can't be fused.
- **Connections in cells** — Connections render, autocomplete, and carry their menu inside cells just as they do in the body.
- **Width** — A table's columns share its width equally until one is resized. A resize writes the delimiter row as a width row whose dashes total exactly 100, each column's count being its percent of the table, and inserting or deleting a column reshares the row so it stays one.
- **Self-healing** — A region is a widget only while it parses as a single GFM table. A table that breaks falls back to raw text with the caret where it was, and tables written elsewhere round-trip byte-for-byte.
- **Selection** — Cross-cell selections become an array of highlighted cells, just like any standard document editor. ⌘C copies it, ⌘X cuts, ⌘V pastes from its corner, Delete blanks it, and Escape or a click elsewhere lets it go; within a single cell, text still selects as text.
- **Clipboard** — Every copy is plain pipe-row text, so it reads as Markdown pasted anywhere, and shape carries the meaning back in: pipe rows fill cells from the paste point, growing the table to fit; a one-column payload with a delimiter is a copied column, its body filling downward and its header landing only where the target's is empty; anything wider with a delimiter is a whole table, which pastes as a fresh table in prose but refuses a table cell, a list line, and the citations section — a paste can never clear what it lands on.
- **Grips** — Hovering a row reveals its grip, and the heading row reveals the hovered column's. Dragging a grip reorders; right-clicking opens the native menu — a row's is Copy, Insert Row Above, Insert Row Below, Clear, and Delete, and a column's is Copy, Align, Insert Column Left, Insert Column Right, Clear, and Delete, with Make Heading Column following Align on the first column, while the heading row's grip speaks for the whole table: Copy Outline (shape and headings, body blank), Copy Content, Clear Row, Clear Table, and Delete. Dragging a column boundary resizes; the header row's grip drags the table as a block, and the strips along the bottom and right edges append a row or column, standing down while you're working inside a cell.

### Embeds

Two forms, each written alone on its own line, render as live tiles on the page: another Page, or a website. A tile is the real thing — a page tile is that page's editor, scrollable and editable in place, and a webpage tile is the live site. The editor's side of it is small: `Engine/` recognizes a lone-line embed, and `Core/MarkdownPM/Embeds/embedWidget.tsx` claims each tile once, in `buildTiles`, and hands the claim to the editor host, which renders the shared `PageTile` or `WebTile` from `Core/Tiles/Surfaces/` — `PageTile` being the same component the dashboard, the Page Window, and the glance pane render through. Both forms stay plain Markdown on disk — Obsidian's `![[Title]]` for a page and the image form `![Label](url)` for a site — so a Nexus reads the same outside Pommora and the tile is presentation over an ordinary line.

- **Page Embeds** — `![[Title]]` embeds that Page in place as an editable tile; edits made within the tile are edits to the page itself. A page tiles once per document, and a lone embed that can't tile — a repeat, the page itself, or one naming a heading or carrying an alias — reads as the connection it holds, its line still an embed line to the index and so out of the Matrix. Embedded pages are blank-line-fenced like tables, and only a deliberate gesture removes one — the grip's Delete, or a selection swept across it. There are five ways to create one: **Embed ▸ Internal Page** in the `/` menu and in the context menu; **Paste As ▸ Embedded Page** on a copied connection; the grip's **Source ▸** tree, which re-aims an existing tile; and typing `![[`, which opens the ordinary connection picker. The grip's **Scale ▸** carries the shared Scale ramp, and both the factor and the tile's dragged height persist per machine and stay with the tile when Source or Edit Link re-aims it. 
- **Webpage Embeds** — `![Label](url)` with an explicit http(s) scheme renders the site as a live tile on the same framework. The tile and everything about it that faces the web belong to Webview.
- **Embeds and Connections** — A wikilink standing alone on its line behind a `!` is an embed line, by the one rule the editor draws by (`loneEmbedTitle`), which the scanner, the index, the picker, and the Matrix all read: the Matrix leaves it out, while renames carry it and every other reader takes it as the link it holds. A `!` anywhere else, or before a Markdown link, changes nothing, and what follows it reads as the link it is.

### Footnotes

GFM reference footnotes work as written: a `[^label]` marker in the body and a `[^label]: text` citation in the run at the end of the document, left as plain GFM on disk. The document model (`Engine/`) identifies that trailing run as the citations section, and a citation only counts as one while the run reaches the document's end — a citation-shaped line sitting above live content is just prose. The citation guard in `Guards/` and the edit handlers in `Citations/` keep the section consistent as the body changes. In the editor, markers draw as their first-use ordinal rather than their label, so footnotes read as 1, 2, 3 in reading order regardless of what they were named, in the body and in table cells alike.

Whether the citations section is visible follows **Show Footnotes By Default**, overridden per page from the **Show Footnotes** / **Hide Footnotes** control in the Subfield bar, and **Jump To Citation On Creation** carries the caret down to a citation you've just made. Clicking a marker's number travels to its citation — or follows it directly, where the citation is exactly one link or Connection — and a citation's own number leads back to its first marker, or copies its reference without one. Right-clicking a marker gives **Edit · Copy · Delete**; a citation gives **Copy · Delete**. Deleting a footnote removes every row its label claims, and editing either end renumbers the section within the same transaction, so a single undo reverses both.

### Block Structure

The editor treats the document as a sequence of blocks — paragraphs, headings, lists, quotes, callouts, code blocks, tables, tiles — resolved from the document model by `Core/MarkdownPM/Engine/blockModel.ts`, and every block has a handle beside it — in the gutter on a page, and in a list's own inset inside a table cell, where there is no gutter (`Core/MarkdownPM/Menus/blockHandles.ts`) that is both how you move it (`Core/MarkdownPM/Gestures/blockDrag.ts`) and where the grip menu lives. Blocks that already carry chrome of their own use it as the handle: the heading's fold chevron, the quote and callout grips, the table's heading-row grip. Dragging the handle relocates the block to the nearest block boundary as one move of its source lines, kept blank-separated at both seams so it never fuses with a neighbor; the gesture runs on the shared pointer gesture (`UIX/Interactions/gesture.ts`), which arms autoscroll, with the editor drawing its own line and shade (`Core/MarkdownPM/Gestures/dragChrome.ts`). A folded heading unfolds when its drag begins.

The handle is also where the grip menu lives. One menu model serves every kind of block, with rows keyed to what that block is:

| Block | Rows |
| -------------------------------------- | -------------------------------------------------------------- |
| Plain (paragraph, quote, callout, code, rule, math) | Delete |
| Heading | Rename · Copy Link · Size ▸ (Paragraph, H1–H6) · Delete — removes the heading line and keeps its body |
| List | Format ▸ (Bulleted, Numbered, Alphabetical, Checklist, Arrowed) · Delete |
| Page tile | Source ▸ (Collections → Sets → Pages) · Scale ▸ · Delete |
| Webpage tile | Edit Link · Scale ▸ · Delete |

**Block Menu:** Typing `/` on an otherwise empty line opens a pane under the caret listing the blocks the editor can make — Headings, Lists, Link, Insert, and Embed — filtered by whatever follows the slash, so `/num` leaves Numbered. The pane's height resizes from its free edge and is remembered per machine, while its width holds. The typed query reads dimmed only while the pane is open, so a line that already reads `/word` stays plain when the caret returns to it. Return or a click removes the typed query and writes the block through the editor's own action dispatch, the one the context menu's items also run; one undo reverts it. The pane is the editor's own, drawn in-app, and won't activate inside code, math, footnotes, behind quote or list markers, or inside table cells and TextPane.

### Context Menu + Shortcuts

Right-clicking text in the editor opens the operating system's own menu rather than an in-app one; where a surface answers the press itself — a block grip, a heading gutter, a list glyph, a citation, a connection — the renderer calls `preventDefault` on the `contextmenu` event, and that withholds the host's editor menu. The right-clicked editor sends what sits under the click — the construct there, whether a footnote could bind — and `Desktop/Actions/editorMenu.ts` pops the native menu from it for that editor alone, so the standard edit roles, spelling, Speech, and Share arrive native and every Pommora item's checked state and presence reflect where you clicked. A resting table cell, which has no editor, sends the same with the source selection the menu's reply acts over, and highlights exactly that range. On either surface, a right-click outside the selection or at the caret acts on the word under the pointer, or at the point where it sits on no word. An apostrophe between letters is part of a word for every word gesture — a double-click, ⌥-arrow motion and selection, ⌥-deletion, and the right-click — so `don't` reads whole and `'quoted'` reads `quoted`, while a code fence reads its language's own word characters until a gesture reaches a contraction, which drops them for the contraction and the word beside it. Its Pommora items come from shared models that both processes read — `Core/Actions/editorMenu.ts`, built from the block menu's rows so both menus share one label and order per block, and `Core/Actions/pasteAsMenu.ts` — so the renderer and main can't disagree about what they offer:

- **Insert ▸** — Blockquote, Callout, Code Block, Table, Horizontal Rule, and — anywhere a marker can bind — Footnote; inside a quote or a fence, Blockquote's or Code Block's row reads checked and picking it takes the block off.
- **Insert Link** — Appears when the selection is itself an address, and points it at itself in place.
- **Change Color ▸** — Over a highlight or a text color, the same rows as its own Format submenu, seated under Select All above the Pommora items.
- **Format ▸** — The inline marks, plus Connection and External Link. **Text Color ▸** lists the seven colors text takes, and **Highlight ▸** below it lists Accent on the highlight chord, then all nine colors below a divider. The checked row is the span's own color; a row in another color recolors it, a row of the other submenu turns a highlight into a text color or back, and the checked row clicked again removes it. The highlight chord itself removes whichever highlight or text color it lands in.
- **Embed ▸** — Internal Page or External Link.
- **Heading ▸** — Paragraph and H1–H6. **Lists ▸** — Bulleted, Numbered, Alphabetical, Checklist, Arrowed.
- **Paste As ▸** — What the clipboard could become rather than what a plain paste would make of it.

An address offers the link forms (Page Title for a web address), Plain Text, and Embedded Link on a blank line; a copied connection, headed or not, or a markdown link naming a page offers Connection and Markdown Link, and Embedded Page where a tile can form; any text offers Footnote wherever a marker can bind. Picked inside a link, a form retargets it — Connection and Markdown Link keeping its shown text under the same **Remove Title On Link Change** rule a paste follows — and a link form writes its own label over the one the link wore.

Keyboard shortcuts are the Format marks' ⌘ chords and the inverse paste on ⌘⇧V, bound from the one command table every reader derives from, so a rebinding in `settings.json` reaches them. Two sets sit outside that table: ⌘8, ⌘', ⌘9 and ⌘[ wrap a one-line selection in their pair, and ⌘/ comments the line while **HTML Shortcuts** is on.

### Design System

The editor's design vocabulary is defined as scoped custom-property families across `markdown-pm.css` and the table widget's `markdown-tables.css`; there is no separate theme module. Body text scales in `em` multiples off the editor's own zoom root; only the page title and the fold chevron take a type-ramp size, multiplied by the editor's scale.

**SOURCE:** `Core/MarkdownPM/markdown-pm.css`, `Core/MarkdownPM/markdown-tables.css`

#### II. Scale

The root of everything: one size factor for structure, one derived factor for glyphs. `--tile-zoom` is a registered `<number>` so a tile's inline Scale interpolates.

| Title              | Token                   | Value · Scope                                                                   |
| ------------------ | ----------------------- | ------------------------------------------------------------------------------- |
| Page Detail Factor | `--page-detail-scale`   | `var(--editor-scale)` · `:root` (`--editor-scale: 1`, the Editor Scale setting); `var(--embed-scale)` · `.page-tile`, `.page-window` (`--embed-scale: 0.9`, the Embed Scale setting) |
| Per-Tile Zoom      | `@property --tile-zoom` | `<number>`, inherits, initial `1`                                               |
| Glyph Scale        | `--glyph-scale`         | `calc(var(--page-detail-scale) * var(--tile-zoom))` · `.mdpm-shell`          |
| Fold Chevron Size  | `--fold-chevron-size`   | `calc(var(--text-headline-size) * var(--glyph-scale))` · `.mdpm-shell`          |

#### II. Header, Banner & Title

The page header's own measures — the title size and the zones the banner and header park in.

| Title | Token | Value · Scope |
| --- | --- | --- |
| Page Title Size | `--detail-title-size` | `calc(var(--text-title-large-size) * var(--page-detail-scale))` · `.mdpm-header .detail-title` |
| Add-Banner Strip | `--banner-add-zone` | `44px` · `.mdpm-header:not(.has-banner)` |
| Header Park Distance | `--header-zone` | JS-set on `.mdpm-shell`; a covered page tile declares its banner height and a window's page its toolbar; fallback `90px` |

#### II. Lists & Outliner

List geometry scopes to `.cm-line.md-list-item` and the lines an item carries; the outliner rail aliases the shared `--list-outline-*` width, gap and radius, reads the color directly, and adds its caps and x-position.

| Title | Token | Value |
| --- | --- | --- |
| Marker Gap | `--list-gap` | `4px` (on `.cm-editor`) |
| Indent Step | `--list-indent` | `20px` |
| Bullet / Number / Task Gutter | `--bullet-zone` / `--number-zone` / `--task-zone` | `16px` / `1.3em` / `1.8em` |
| Bullet Glyph | `--bullet-size` | `1.25em` |
| Inner-Gutter Origin | `--list-origin` | `0px`; `16px` in quotes; callout pad in callouts |
| Text Column | `--list-words` | `calc((var(--list-level, 0) + 1) * var(--list-indent) + var(--list-zone, var(--bullet-zone)))` |
| Rail Width / Gap / Radius / Color | `--outline-width` / `--outline-gap` / `--outline-radius` | → the matching `--list-outline-*` tokens; the color is read straight from `--list-outline-color`, unaliased |
| Rail Level | `--rail-level` | JS-set per rail element |

#### II. Quotes, Callouts & Code

The box constructs — quote, callout, code, and highlight — share a corner radius and a gap and each names its own knobs over them.

| Title | Token | Value · Scope |
| --- | --- | --- |
| Quote Bar | `--bar-width` / `--bar-color` / `--bar-radius` | `4px` / → label-tertiary / `2px` · `.md-blockquote` |
| Quote Box | `--box-fill` / `--box-radius-r` | → fill-tertiary / `6px` |
| Quote Gap | `--blockquote-gap` | → box gap |
| Callout Frame | `--callout-border` / `--callout-bw` / `--callout-radius` | → label-tertiary / `1.5px` / `6px` · `.md-callout` |
| Callout Padding | `--callout-pad` / `--callout-gap` / `--callout-inner-pad` | `16px` / → box gap / `8px` |
| Callout Grip | `--grip-x` / `--grip-y` | `-18px` / `4px` |
| Nested Quote | `--nested-quote-bar` / `--nested-quote-bar-radius` / `--box-radius-r` / `--nested-quote-gap` / `--nested-quote-inset` | `3px` / `2px` / `5px` / `8px` / `2px` · `.md-callout.md-blockquote-nested` |
| Code Block | `--box-fill` / `--codeblock-radius` / `--box-pad` / `--codeblock-pad` | fill-quaternary / → box corner / `6px` / `12px` (`10px` inside quotes and callouts) · `.codeblock`, whose text is a bare `font-size: 0.85em` |
| Diff Lines | `--diff-bar` / `--diff-radius` | `3px` / `4px` · `.codeblock-diff` — the bar green, red, or light blue at tint-secondary over its fill at tint-quinary, both opening at the sign's column, which reserves the sign and a list gap |
| Box Corner | `--md-box-radius` | `6px` · `:root` — what quote, callout, code and highlight round to; each still names its own knob |
| Box Gap | `--md-box-gap-base` / `--md-box-gap` | `6px` · `:root` / `base × --glyph-scale` · `.mdpm-shell` — what quote, callout, code and the table float off their neighbours by, scaling with the surface |
| Highlight | `--paint` / `--highlight` / `--highlight-bleed` | the span's color, or the accent without one, at tint-secondary / `0.1em` · `.md-highlight` |
| Language Tag | `.codeblock-language` | Inter at emphasized weight, name at → label-control, its mark at → label-secondary, `1.15em` — thirteen languages carry a mark; the tag is the block's copy control, and a diff block's is Segmented's outlined `button-inline` pill (`.codeblock-tally`), its counts green and red at tint-primary |
| Code Path | `.codeblock-name` | NavTrail's `option` trail in the tag — titles at → label-control, chevrons at → label-secondary — `4px` past the tag's gap from a diff's tally; its mark (`.codeblock-path-mark`) at → label-tertiary shows under `:root.codeblock-path-icons` |
| Line-Number Zone | `--codeblock-line-zone` | `calc(3ch + var(--list-gap))` · `:root.codeblock-line-count` |

#### II. Syntax Colors

One pastel recipe: `color-mix(in srgb, var(--syntax-solid) var(--tint-primary), var(--label-primary))` — the same tint-step system as the rest of the design system.

| Title | Token | Value |
| --- | --- | --- |
| Pastel Mix Step | `--tint-primary` | 60% |
| Keyword / String / Number | `--syntax-solid` on `.syntax-keyword` / `.syntax-string` / `.syntax-number` | purple / green / orange solids |
| Property / Function / Type | `.syntax-property` / `.syntax-function` / `.syntax-type` | light-blue / yellow / cyan solids |

#### II. Embeds & Autocomplete

The tile ring and grip, and the autocomplete pane's own width bounds.

| Title | Token | Value · Scope |
| --- | --- | --- |
| Editing / Resizing Tile Ring | `--tile-border-color` | → accent-stroke / accent-stroke-hot · `.mdpm-embed-tile` states |
| Embed Grip Top | `--grip-top` | `28px` · `.mdpm-embed-line` |
| Autocomplete | `AC_BOUNDS` | fits its titles `180px`–`320px` wide until its width is resized, then `180px`–`480px`; the height ceiling opens at UIX's `PANE_MAX_HEIGHT` (`240px`) and resizes from `120px` — the pane is a MenuBase, which owns its radius |

---

#### Known Issues

- **An unreproduced renderer crash** on a programmatic scroll toward a table inside an embed tile — the window goes black with no crash log, and the same jump replays cleanly.
- **A code fence on the first line of a callout reads as prose** — the fence grammar admits only whitespace and `>` before its marker run, so a fence authored on the head line sits behind the `[!type]` tag.
- There isn't yet a defined length or derivation optimization structure in place yet — it's a long-term goal, but isn't something that needs to be addressed immediately.

#### Pending

- **Multi-citation markers** — `[^#-#]`, one marker binding two footnotes.
- **Image and LaTeX rendering** — LaTeX is detected and styled only; an image-style `![[file.png]]` line draws as the phantom connection it holds. The bang-paren form is the webpage embed, so a future image renderer arrives through the wiki form.
- **Heading fold and tables inside a callout** — headings render there, but the chevron isn't prefix-aware; a table inside a callout renders as raw text.
- **Outliner rails on numbered and arrow lists** — the guide is bullets, checklists, and alphabetical lists only.
- **Language ▸ on the code block grip** — retyping a block's language from its grip, following the list's Format ▸.
