# element-picker

[![demo](https://img.shields.io/badge/demo-live-c2410c)](https://marcelgb-dev.github.io/element-picker/demo.html) [![license](https://img.shields.io/badge/license-MIT-blue)](LICENSE) [![deps](https://img.shields.io/badge/dependencies-0-success)]() [![size](https://img.shields.io/badge/single%20file-34%20kB-black)](element-picker.js)

**Tap any element on a page, write a note, get markdown (selector + computed styles + text) to paste into your AI agent.** One file, no dependencies, works on desktop and on a real phone.

![Demo: picking elements on a mobile page and copying the feedback markdown](assets/demo.gif)

This started as a way to give design feedback on static HTML mockups **from a phone**: tap the thing that's off, type "this headline is too big on mobile", and paste the result into the agent chat. It keeps the element's exact selector, its computed styles, its text and your note, so the agent gets the precise piece instead of "the header area, kind of".

## Quick start

```html
<body>
  ...
  <script src="element-picker.js"></script>
</body>
```

No config, no build. A floating **＋ Pick element** button appears:

1. Tap it → pick mode (banner at the top).
2. Tap an element → a bottom sheet shows its tag, selector, text preview, computed styles and a **note** field.
3. **Keep picking** saves the note and lets you mark more (numbered orange marks). **Copy all** copies the markdown for every marked element.

Or load it from a CDN:

```html
<script src="https://cdn.jsdelivr.net/gh/marcelgb-dev/element-picker@v1.3.0/element-picker.js"></script>
```

Try it live on the [demo page](https://marcelgb-dev.github.io/element-picker/demo.html).

## Edit text and save it into the HTML

![Edit text demo: tap a headline, rewrite it, press Save; the change lands in the HTML](assets/edit-demo.gif)

Serve the folder with `serve-edit.py` (stdlib only, ships in this repo) instead of `http.server`:

```bash
python3 serve-edit.py . --port 8099
```

It injects the script with a token, disables caching and exposes `POST /__edit`. An **✎ Edit text** button appears next to the picker: tap a text (a leaf element), rewrite it in place and press **Save**. The server finds that text in the HTML source (tolerating indentation, line breaks and HTML entities) and writes the change back atomically, escaping `<`, `>`, `&` in the new text. If the old text is not verbatim in the source (e.g. it contains tags) it answers 404; if it appears more than once, 409; edits only touch `.html`/`.htm` files inside the served folder, and every POST needs the page token. Use it for local or private-network previews; don't expose it to the internet.

## What it does

- **Innermost element under your finger**, like DevTools' inspector. To pick a card, tap its edge/padding.
- **Multi-select by drag**: in pick mode, hold and drag (mouse: press and drag; touch: long-press ~320 ms, then drag) to paint elements of the same kind as the first one. Releasing creates a **group** with one shared note; the markdown lists every element.
- **Dedupe**: tapping an already-marked element reopens its sheet with its note instead of duplicating it. **Unmark** removes it (one click, no confirm; marks renumber).
- **Clear** wipes everything; **Pick more** reopens pick mode with current marks to add or unmark.
- **Clipboard on plain http**: `navigator.clipboard` doesn't exist outside a secure context, so the script falls back to `document.execCommand('copy')` and, if that fails too, opens a box with the text to copy manually.
- **Isolated UI**: the whole widget lives in a Shadow DOM, so host page styles don't leak in and yours don't leak out.
- **Edit text mode** (only with `serve-edit.py`): tap a text, rewrite it, Save. Leaf elements only; containers with children get a warning. Enter saves, Escape cancels. It stays in edit mode after saving so you can fix several texts in a row.

## Output

```markdown
## UI feedback (2 elements)
- viewport: 360×728

### 1. <h1> — «Point at anything and tell me what's off»
- selector: `body > main > h1`
- styles: font 700 30px/31.5px Georgia; color rgb(28, 25, 23); margin 10px 0px 12px; display block; letter-spacing -0.3px; box 354x95 @ (18,108)
- note: The headline is too big on mobile

### 2. Group — 3 elements
- note: The three prices don't line up
- 1) <div.price> — «4,99 €»
  - selector: `… > div.price`
  - styles: …
- 2) <div.price> — «9,99 €»
  - selector: `… > div.price`
  - styles: …
```

Style values are only the ones with real content (no `transparent background`, `0px border`, `gap normal`, …). `viewport` is emitted once in the header, and per element only when it changes.

### How the selector is chosen

1. `#id` if unique.
2. `tag[data-testid="…"]`, `tag[data-tour="…"]` or `tag[name="…"]` if unique.
3. Path like `body > main > article.card:nth-of-type(2) > div.price` (up to 2 classes per step, `:nth-of-type` where needed).

## For AI agents

`SKILL.md` in this repo is a portable skill (the standard `SKILL.md` frontmatter: `name`, `description`). Hand it to an agent that supports skills (Claude Code, Hermes, …) and it will know when to inject the script into a page, how to serve it so a human can review it, and how to read the pasted feedback. Without a skill system, the whole usage is the three lines in **Quick start** above — the script needs no instructions.

## API (for tests)

```js
window.ElementPicker.version
window.ElementPicker.state()   // {picking, entries, elements, groups, lastCopied, sheetOpen, editing, hasEditor, editingText, markdown}
window.ElementPicker.pick(el)  // mark an element as if tapped
window.ElementPicker.setPicking(bool)
window.ElementPicker.setEditing(bool)
window.ElementPicker.saveTextEdit()
window.ElementPicker.cancelTextEdit()
window.ElementPicker.copyAll() // copies the markdown
window.ElementPicker.clear()
window.ElementPicker.markdown()
```

## Demo and QA

- `demo.html` is a deliberately silly test page; serve it with `python3 serve-edit.py . --port 8099` (or `python3 -m http.server 8099` for picker-only) and open it from your phone (same LAN).
- `qa-picker.js` is a real-browser test: Chromium headless, mobile viewport 390×844 touch @2x, 38 checks, including long-press + touch drag:

```bash
npm i puppeteer-core
node qa-picker.js
node qa-edit.js   # starts serve-edit.py over a tmp folder: 44 checks (API + browser edit flow)
# CHROME=/path/to/chrome PAGE=file:///path/to/demo.html node qa-picker.js
```

- GIFs: `record-demo.js` re-records `assets/demo.gif` (picking) and `record-edit-demo.js` re-records `assets/edit-demo.gif` (edit text); both drive headless Chromium and assemble the GIF with ffmpeg (`record-edit-demo.js` needs `serve-edit.py` and ffmpeg in `PATH` or `FFMPEG=`).

## Notes and alternatives

- For a full React app on desktop, the mature options are [Mesurer](https://github.com/ibelick/mesurer) (MIT) and [Agentation](https://github.com/benjitaylor/agentation) (PolyForm, not OSI). This script is the zero-dependency, works-on-your-phone take.
- No network calls, no tracking, no storage.

## License

MIT — see [LICENSE](LICENSE).
