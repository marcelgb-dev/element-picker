# element-picker

[![demo](https://img.shields.io/badge/demo-live-c2410c)](https://marcelgb-dev.github.io/element-picker/demo.html) [![license](https://img.shields.io/badge/license-MIT-blue)](LICENSE) [![deps](https://img.shields.io/badge/dependencies-0-success)]() [![size](https://img.shields.io/badge/single%20file-26%20kB-black)](element-picker.js)

**Tap any element on a page, write a note, get markdown (selector + computed styles + text) to paste into your AI agent.** One file, no dependencies, works on desktop and — unlike the rest — on a real phone.

![Demo: picking elements on a mobile page and copying the feedback markdown](assets/demo.gif)

This started as a way to give design feedback on static HTML mockups **from a phone**: tap the thing that's off, type "this headline is too big on mobile", and paste the result into the agent chat. It keeps the element's exact selector, its computed styles, its text and your note, so the agent gets the precise piece instead of "the header area, kind of".

## Quick start

```html
<body>
  ...
  <script src="element-picker.js"></script>
</body>
```

No config, no build. A floating **＋ Señalar elemento** button appears:

1. Tap it → pick mode (banner at the top).
2. Tap an element → a bottom sheet shows its tag, selector, text preview, computed styles and a **note** field.
3. **Seguir marcando** saves the note and lets you mark more (numbered orange marks). **Copiar todo** copies the markdown for every marked element.

Or load it from a CDN:

```html
<script src="https://cdn.jsdelivr.net/gh/marcelgb-dev/element-picker@main/element-picker.js"></script>
```

Try it live on the [demo page](https://marcelgb-dev.github.io/element-picker/demo.html).

## What it does

- **Innermost element under your finger**, like DevTools' inspector. To pick a card, tap its edge/padding.
- **Multi-select by drag**: in pick mode, hold and drag (mouse: press and drag; touch: long-press ~320 ms, then drag) to paint elements of the same kind as the first one. Releasing creates a **group** with one shared note; the markdown lists every element.
- **Dedupe**: tapping an already-marked element reopens its sheet with its note instead of duplicating it. **Desmarcar** removes it (one click, no confirm; marks renumber).
- **Limpiar** clears everything; **Marcar más** reopens pick mode with current marks to add or unmark.
- **Clipboard on plain http**: `navigator.clipboard` doesn't exist outside a secure context, so the script falls back to `document.execCommand('copy')` and, if that fails too, opens a box with the text to copy manually.
- **Isolated UI**: the whole widget lives in a Shadow DOM, so host page styles don't leak in and yours don't leak out.

## Output

```markdown
## Feedback de UI (2 elementos)
- viewport: 360×728

### 1. <h1> — «Point at anything and tell me what's off»
- selector: `body > main > h1`
- estilos: font 700 30px/31.5px Georgia; color rgb(28, 25, 23); margin 10px 0px 12px; display block; letter-spacing -0.3px; caja 354x95 @ (18,108)
- nota: The headline is too big on mobile

### 2. Grupo — 3 elementos
- nota: The three prices don't line up
- 1) <div.precio> — «4,99 €»
  - selector: `… > div.precio`
  - estilos: …
- 2) <div.precio> — «9,99 €»
  - selector: `… > div.precio`
  - estilos: …
```

Style values are only the ones with real content (no `transparent background`, `0px border`, `gap normal`, …). `viewport` is emitted once in the header, and per element only when it changes.

### How the selector is chosen

1. `#id` if unique.
2. `tag[data-testid="…"]`, `tag[data-tour="…"]` or `tag[name="…"]` if unique.
3. Path like `body > main > article.tarjeta:nth-of-type(2) > div.precio` (up to 2 classes per step, `:nth-of-type` where needed).

## For AI agents

`SKILL.md` in this repo is a portable skill (the standard `SKILL.md` frontmatter: `name`, `description`). Hand it to an agent that supports skills (Claude Code, Hermes, …) and it will know when to inject the script into a page, how to serve it so a human can review it, and how to read the pasted feedback. Without a skill system, the whole usage is the three lines in **Quick start** above — the script needs no instructions.

## API (for tests)

```js
window.ElementPicker.version
window.ElementPicker.state()   // {picking, entries, elements, groups, lastCopied, sheetOpen, markdown}
window.ElementPicker.pick(el)  // mark an element as if tapped
window.ElementPicker.setPicking(bool)
window.ElementPicker.copyAll() // copies the markdown
window.ElementPicker.clear()
window.ElementPicker.markdown()
```

## Demo and QA

- `demo.html` is a deliberately silly test page; serve it with `python3 -m http.server 8099` and open it from your phone (same LAN).
- `qa-picker.js` is a real-browser test: Chromium headless, mobile viewport 390×844 touch @2x, 36 checks, including long-press + touch drag:

```bash
npm i puppeteer-core
node qa-picker.js
# CHROME=/path/to/chrome PAGE=file:///path/to/demo.html node qa-picker.js
```

## Notes and alternatives

- **UI language**: the picker labels are in Spanish (the author's language). They are plain strings inside `element-picker.js` if you want to translate them.
- For a full React app on desktop, the mature options are [Mesurer](https://github.com/ibelick/mesurer) (MIT) and [Agentation](https://github.com/benjitaylor/agentation) (PolyForm, not OSI). This script is the zero-dependency, works-on-your-phone take.
- No network calls, no tracking, no storage.

## License

MIT — see [LICENSE](LICENSE).
