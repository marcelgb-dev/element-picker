---
name: element-picker
description: "Use when collecting UI feedback on an HTML page or mockup with element-picker.js."
version: 1.0.0
license: MIT
---

# Element Picker — point at elements on a page and copy the feedback

`element-picker.js` is a single-file, dependency-free script you inject into any HTML page: the reviewer taps an element, types a note, and copies markdown with the element's selector, computed styles, text and note — ready to paste into the chat.

It exists for the case where the reviewer is a human on a **phone** (or any browser) giving visual feedback on a static mockup or web page and the agent needs to know *which* element they mean.

## When to use

- A mockup/page is ready for someone to review and you expect element-level feedback ("this headline is too big", "the prices don't line up").
- The reviewer will open it on a phone or another machine; the agent's preview pane can't be driven by them.
- You want text-to-paste feedback instead of a screenshot the agent has to guess coordinates from.

## How to use it in a page

1. Copy `element-picker.js` next to the HTML and add before `</body>`:
   ```html
   <script src="element-picker.js"></script>
   ```
2. Serve the directory so the reviewer can reach it (e.g. `python3 -m http.server 8099 --bind 0.0.0.0 --directory <dir>`; if the reviewer is on a phone, give them your LAN/VPN address). Check with `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8099/`.
3. Verify the script is in the served HTML **before** sending the link:
   `chrome --headless --dump-dom '<url>?v=1' | grep 'id="element-picker-host"'`
   If you serve a copy/snapshot of the page, add the script to the source HTML and re-sync the copy.
4. After editing HTML/JS, tell the reviewer to reload with `?v=N` — static servers don't cache-bust and phones cache.
5. When they're done, stop the server.

## What the reviewer sees

- Floating **＋ Señalar elemento** button → pick mode (banner on top) → tap an element → bottom sheet with tag, selector, text preview, styles, note field, and **Seguir marcando** / **Copiar todo**.
- Tapping an already-marked element reopens its sheet (no duplicate); **Desmarcar** removes it.
- Hold and drag (touch: long-press ~320 ms) selects a same-type group with a single note.
- **Limpiar** clears; **Marcar más** reopens pick mode keeping current marks.

## What the agent receives

```markdown
## Feedback de UI (2 elementos)
- viewport: 390×844

### 1. <h1> — «…»
- selector: `body > main > h1`
- estilos: font 700 30px/31.5px Georgia; color rgb(28, 25, 23); …; caja 354x95 @ (18,108)
- nota: The headline is too big on mobile

### 2. Grupo — 3 elementos
- nota: The three prices don't line up
- 1) <div.precio> — «4,99 €»
  - selector: `… > div.precio`
  - estilos: …
```

The selector is `#id` if unique, else `[data-testid]`/`[data-tour]`/`[name]` if unique, else a `body > … > tag.clase:nth-of-type(n)` path. The computed styles list only properties with real values; the box is `WxH @ (x,y)` in CSS px.

## Ground rules and pitfalls

- **Plain `http://` is not a secure context**: `navigator.clipboard` doesn't exist. The script falls back to `document.execCommand('copy')` and then to a manual-copy box. If a copy fails on a phone, that's expected on `http`, not a bug.
- **Innermost element wins** (DevTools behavior). To mark a card, tap its edge/padding, not its text.
- **Drag needs long-press on touch**: don't set `touch-action:none` on the page (it breaks normal scrolling); the script handles this.
- **Shadow DOM isolation**: the widget lives in a shadow root; query its controls via `document.getElementById('element-picker-host').shadowRoot`.
- **Viewport**: style/layout values depend on the window size; the header records it once. Compare like with like when applying feedback.

## QA

```bash
npm i puppeteer-core
node qa-picker.js     # Chromium headless, mobile 390×844 @2x touch, 36 checks
# CHROME=/path/to/chrome PAGE=file:///path/to/page.html node qa-picker.js
```

The script exposes `window.ElementPicker.{state,pick,setPicking,copyAll,clear,markdown}` for test harnesses.

## Alternatives

For a real React app on desktop, [Mesurer](https://github.com/ibelick/mesurer) (MIT) and [Agentation](https://github.com/benjitaylor/agentation) (PolyForm, non-OSI) are more complete. This script is the zero-dependency, mobile-friendly version for HTML and mockups.
