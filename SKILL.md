---
name: element-picker
description: "Use when collecting UI feedback or editing text on an HTML page or mockup with element-picker.js."
version: 1.3.0
license: MIT
---

# Element Picker — point at elements on a page and copy the feedback

`element-picker.js` is a single-file, dependency-free script you inject into any HTML page: the reviewer taps an element, types a note, and copies markdown with the element's selector, computed styles, text and note — ready to paste into the chat.

It also has an **Edit text** mode: tap a text, rewrite it in place and save the change straight into the HTML file. That needs the page served by `serve-edit.py` (stdlib only, lives next to the script).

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

## Editing text (serve-edit.py)

To let the reviewer change copy on the phone and keep the change in the HTML:

```bash
python3 serve-edit.py <dir> --port 8099
```

- Serves `<dir>` with `Cache-Control: no-store`, replaces any `element-picker.js` reference in served HTML (or appends one before `</body>`) with `/__element-picker.js?token=…`, and exposes `GET /__edit/ping` and `POST /__edit`.
- The **✎ Edit text** button appears next to the FAB only when the script is served with a token and the ping answers. Mode: tap a text (leaf element) → it becomes `contenteditable=plaintext-only` with a top bar **Cancel / Save**; Save POSTs `{file, old, new}` with `file = location.pathname`; the server locates the text in the source (whitespace-tolerant, HTML entities allowed) and rewrites it atomically, escaping `<`, `>`, `&` in the new text.
- Errors: 404 when the old text is not verbatim in the source (e.g. it contains tags), 409 when it appears more than once, 403 without token or outside the served folder.
- Enter saves, Escape cancels, Escape with no open text leaves the mode; an element with child elements is rejected with a toast.
- Previews only: bind to localhost/LAN/VPN, never expose to the Internet.

## What the reviewer sees

- Floating **＋ Pick element** button → pick mode (banner on top) → tap an element → bottom sheet with tag, selector, text preview, styles, note field, and **Keep picking** / **Copy all**.
- Tapping an already-marked element reopens its sheet (no duplicate); **Unmark** removes it.
- Hold and drag (touch: long-press ~320 ms) selects a same-type group with a single note.
- **Clear** wipes everything; **Pick more** reopens pick mode keeping current marks.

## What the agent receives

```markdown
## UI feedback (2 elements)
- viewport: 390×844

### 1. <h1> — «…»
- selector: `body > main > h1`
- styles: font 700 30px/31.5px Georgia; color rgb(28, 25, 23); …; box 354x95 @ (18,108)
- note: The headline is too big on mobile

### 2. Group — 3 elements
- note: The three prices don't line up
- 1) <div.price> — «4,99 €»
  - selector: `… > div.price`
  - styles: …
```

The selector is `#id` if unique, else `[data-testid]`/`[data-tour]`/`[name]` if unique, else a `body > … > tag.class:nth-of-type(n)` path. The computed styles list only properties with real values; the box is `WxH @ (x,y)` in CSS px.

## Ground rules and pitfalls

- **Plain `http://` is not a secure context**: `navigator.clipboard` doesn't exist. The script falls back to `document.execCommand('copy')` and then to a manual-copy box. If a copy fails on a phone, that's expected on `http`, not a bug.
- **Innermost element wins** (DevTools behavior). To mark a card, tap its edge/padding, not its text.
- **Drag needs long-press on touch**: don't set `touch-action:none` on the page (it breaks normal scrolling); the script handles this.
- **Shadow DOM isolation**: the widget lives in a shadow root; query its controls via `document.getElementById('element-picker-host').shadowRoot`.
- **Viewport**: style/layout values depend on the window size; the header records it once. Compare like with like when applying feedback.

## QA

```bash
npm i puppeteer-core
node qa-picker.js     # Chromium headless, mobile 390×844 @2x touch, 38 checks
node qa-edit.js       # serve-edit.py over a tmp folder, 44 checks (API + browser edit flow)
# CHROME=/path/to/chrome PAGE=file:///path/to/page.html node qa-picker.js
```

The script exposes `window.ElementPicker.{state,pick,setPicking,setEditing,saveTextEdit,cancelTextEdit,copyAll,clear,markdown}` for test harnesses. `state()` also carries `editing`, `hasEditor` and `editingText`.

## Alternatives

For a real React app on desktop, [Mesurer](https://github.com/ibelick/mesurer) (MIT) and [Agentation](https://github.com/benjitaylor/agentation) (PolyForm, non-OSI) are more complete. This script is the zero-dependency, mobile-friendly version for HTML and mockups.
