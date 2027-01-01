/* element-picker.js — point at elements on a page and copy the feedback (selector + styles + text).
 * Usage: <script src="element-picker.js"></script>  (no dependencies, works on desktop and mobile)
 * v1.3.0 — "Edit text" mode: tap a text, rewrite it and save the change into the HTML. Serve the page with
 *          serve-edit.py, which injects this script with ?token=… and handles POST /__edit; without it no button.
 * Marcel — MIT
 */
(function () {
  'use strict';
  if (window.ElementPicker) return;

  // entries: [{ elements: [{ el, selector, tag, text, styles, viewport }], note }]
  var entries = [];
  var picking = false;
  var host, shadow, els = {};
  var lastCopied = '';
  var activeEntry = null;
  var drag = null;
  var suppressClick = false;
  var BANNER_TEXT = 'Tap an element, or hold & drag to mark several · ✕ Exit when done';
  var EDITING_TEXT = 'Tap a text to change it · ✕ Exit when done';
  var editing = false;      // "Edit text" mode
  var editCtx = null;       // { el, oldText, prev } of the text being edited
  var editSaving = false;
  var editToken = '';
  var hasEditor = false;
  var SELF = document.currentScript;

  // ---------- helpers ----------
  function esc(s) {
    return (window.CSS && CSS.escape) ? CSS.escape(s)
      : String(s).replace(/[^a-zA-Z0-9_-]/g, function (c) { return '\\' + c; });
  }
  function isUnique(sel) {
    try { return document.querySelectorAll(sel).length === 1; } catch (e) { return false; }
  }
  function selectorFor(el) {
    if (!el || el.nodeType !== 1) return '';
    if (el.id && isUnique('#' + esc(el.id))) return '#' + esc(el.id);
    var attrs = ['data-testid', 'data-tour', 'name'];
    for (var i = 0; i < attrs.length; i++) {
      var v = el.getAttribute && el.getAttribute(attrs[i]);
      if (v) {
        var s = el.tagName.toLowerCase() + '[' + attrs[i] + '="' + v.replace(/"/g, '\\"') + '"]';
        if (isUnique(s)) return s;
      }
    }
    var parts = [], cur = el;
    while (cur && cur.nodeType === 1 && cur !== document.documentElement) {
      if (cur.id && isUnique('#' + esc(cur.id))) { parts.unshift('#' + esc(cur.id)); break; }
      var part = cur.tagName.toLowerCase();
      var cls = Array.prototype.slice.call(cur.classList, 0, 2).map(function (c) { return '.' + esc(c); }).join('');
      part += cls;
      var parent = cur.parentElement;
      if (parent) {
        var sameTag = Array.prototype.filter.call(parent.children, function (c) { return c.tagName === cur.tagName; });
        if (sameTag.length > 1) part += ':nth-of-type(' + (sameTag.indexOf(cur) + 1) + ')';
      }
      parts.unshift(part);
      cur = cur.parentElement;
    }
    return parts.join(' > ');
  }
  function styleSummary(el) {
    var cs = getComputedStyle(el), r = el.getBoundingClientRect();
    function n(v) { return String(v).replace(/\s+/g, ' ').trim(); }
    var bits = [];
    bits.push('font ' + cs.fontWeight + ' ' + cs.fontSize + '/' + cs.lineHeight + ' ' +
      (cs.fontFamily || '').split(',')[0].replace(/["']/g, ''));
    bits.push('color ' + cs.color);
    var bg = cs.backgroundColor;
    if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') bits.push('background ' + bg);
    if (n(cs.padding) !== '0px') bits.push('padding ' + n(cs.padding));
    if (n(cs.margin) !== '0px') bits.push('margin ' + n(cs.margin));
    if (cs.borderTopStyle !== 'none' && parseFloat(cs.borderTopWidth) > 0) {
      bits.push('border ' + cs.borderTopWidth + ' ' + cs.borderTopStyle + ' ' + cs.borderTopColor);
    }
    if (n(cs.borderRadius) !== '0px') bits.push('radius ' + n(cs.borderRadius));
    bits.push('display ' + cs.display);
    if (cs.gap && cs.gap !== 'normal') bits.push('gap ' + cs.gap);
    if (cs.textAlign && cs.textAlign !== 'start') bits.push('align ' + cs.textAlign);
    if (cs.letterSpacing && cs.letterSpacing !== 'normal') bits.push('letter-spacing ' + cs.letterSpacing);
    if (cs.textTransform && cs.textTransform !== 'none') bits.push('text-transform ' + cs.textTransform);
    if (cs.boxShadow && cs.boxShadow !== 'none') bits.push('shadow ' + cs.boxShadow);
    if (cs.opacity && cs.opacity !== '1') bits.push('opacity ' + cs.opacity);
    bits.push('box ' + Math.round(r.width) + 'x' + Math.round(r.height) +
      ' @ (' + Math.round(r.left + window.scrollX) + ',' + Math.round(r.top + window.scrollY) + ')');
    return bits.join('; ');
  }
  function textOf(el) {
    var t = el.innerText || el.value || el.getAttribute('alt') || '';
    return String(t).replace(/\s+/g, ' ').trim().slice(0, 80);
  }
  function tagOf(el) {
    return el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') +
      (el.classList.length ? '.' + Array.prototype.slice.call(el.classList, 0, 2).join('.') : '');
  }
  function makeElement(el) {
    return {
      el: el,
      selector: selectorFor(el),
      tag: tagOf(el),
      text: textOf(el),
      styles: styleSummary(el),
      viewport: window.innerWidth + '×' + window.innerHeight
    };
  }
  function findEntry(el) {
    if (!el) return null;
    for (var i = 0; i < entries.length; i++) {
      for (var j = 0; j < entries[i].elements.length; j++) {
        if (entries[i].elements[j].el === el || entries[i].elements[j].selector === selectorFor(el)) return entries[i];
      }
    }
    return null;
  }
  function totalElements() {
    return entries.reduce(function (n, en) { return n + en.elements.length; }, 0);
  }

  // ---------- UI (shadow DOM, isolated from the host page) ----------
  var CSS_TEXT = [
    ':host{all:initial}',
    '*{box-sizing:border-box}',
    '[hidden]{display:none!important}',
    '.ui{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:14px;line-height:1.35;color:#111}',
    '#fabwrap,#sheet,#fallback,#editbar{pointer-events:auto}',
    'button{font:inherit;cursor:pointer;border:0;border-radius:999px;padding:10px 16px;background:#111;color:#fff;box-shadow:0 4px 14px rgba(0,0,0,.25)}',
    'button.ghost{background:#fff;color:#111;border:1px solid #d4d4d8;box-shadow:0 2px 8px rgba(0,0,0,.15)}',
    'button.small{padding:7px 12px;font-size:13px}',
    '#fabwrap{position:fixed;right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));display:flex;gap:8px;align-items:center;z-index:3}',
    '#editbar{position:fixed;top:calc(10px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);display:flex;gap:8px;align-items:center;background:#fff;border:1px solid #d4d4d8;border-radius:999px;padding:6px 8px 6px 14px;box-shadow:0 4px 14px rgba(0,0,0,.25);z-index:5;max-width:94vw}',
    '#editbar span{font-size:13px;color:#3f3f46;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:34vw}',
    '#editbar button{padding:7px 12px;font-size:13px}',
    '#banner{position:fixed;top:calc(10px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);background:#111;color:#fff;padding:8px 14px;border-radius:999px;font-size:13px;z-index:3;box-shadow:0 4px 14px rgba(0,0,0,.3);max-width:92vw;text-align:center;pointer-events:none}',
    '#hl{position:fixed;pointer-events:none;outline:2px solid #2563eb;outline-offset:1px;background:rgba(37,99,235,.14);border-radius:4px;z-index:1;display:none}',
    '#dragmarks{position:fixed;inset:0;pointer-events:none;z-index:1}',
    '.drag-mark{position:fixed;pointer-events:none;outline:2px solid #2563eb;outline-offset:1px;background:rgba(37,99,235,.14);border-radius:4px}',
    '.mark{position:fixed;pointer-events:none;outline:2px dashed #f59e0b;outline-offset:1px;background:rgba(245,158,11,.10);border-radius:4px;z-index:1}',
    '.mark b{position:absolute;top:-10px;left:-10px;min-width:20px;height:20px;border-radius:999px;background:#f59e0b;color:#111;font-weight:700;font-size:12px;line-height:20px;text-align:center;padding:0 4px;box-shadow:0 1px 4px rgba(0,0,0,.35)}',
    '#sheet{position:fixed;left:0;right:0;bottom:0;background:#fff;border-radius:16px 16px 0 0;box-shadow:0 -8px 30px rgba(0,0,0,.25);padding:14px 14px calc(14px + env(safe-area-inset-bottom,0px));z-index:4;display:none;max-height:80vh;overflow:auto}',
    '#sheet h3{margin:0 0 4px;font-size:15px;font-weight:700}',
    '#sheet .sel{margin:0 0 6px;font:12px/1.4 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:#2563eb;word-break:break-all}',
    '#sheet .txt{margin:0 0 8px;color:#3f3f46;font-size:13px}',
    '#sheet .sty{margin:0 0 10px;color:#71717a;font-size:11px;line-height:1.45;word-break:break-word}',
    '#sheet .list{margin:0 0 10px;padding:0 0 0 18px;font:12px/1.45 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:#3f3f46;max-height:130px;overflow:auto}',
    '#sheet .list li{margin:0 0 4px}',
    '#note{width:100%;min-height:64px;border:1px solid #d4d4d8;border-radius:10px;padding:9px 10px;font:16px/1.35 system-ui,sans-serif;color:#111;resize:vertical;margin-bottom:10px}',
    '#sheet .row{display:flex;gap:8px}',
    '#sheet .row button{flex:1}',
    '#sheet #unmark{width:100%;margin-top:8px}',
    '#toast{position:fixed;left:50%;bottom:calc(78px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);background:#111;color:#fff;padding:9px 16px;border-radius:999px;font-size:13px;z-index:5;display:none;max-width:92vw;text-align:center;box-shadow:0 4px 14px rgba(0,0,0,.3);pointer-events:none}',
    '#fallback{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:6;display:none;align-items:flex-end}',
    '#fallback div{background:#fff;width:100%;border-radius:16px 16px 0 0;padding:14px 14px calc(14px + env(safe-area-inset-bottom,0px))}',
    '#fallback textarea{width:100%;height:34vh;border:1px solid #d4d4d8;border-radius:10px;padding:8px;font:12px/1.4 ui-monospace,monospace;color:#111;margin:8px 0}',
    '#fallback p{margin:0;font-size:13px;color:#3f3f46}'
  ].join('\n');

  function buildUi() {
    host = document.createElement('div');
    host.id = 'element-picker-host';
    host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483646';
    shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = '<style>' + CSS_TEXT + '</style>' +
      '<div class="ui">' +
      '<div id="hl"></div><div id="dragmarks"></div><div id="marks"></div>' +
      '<div id="banner" hidden>' + BANNER_TEXT + '</div>' +
      '<div id="editbar" hidden><span id="eb-label">Editing</span>' +
      '<button id="e-cancel" class="ghost small">Cancel</button>' +
      '<button id="e-save" class="small">Save</button></div>' +
      '<div id="fabwrap">' +
      '<button id="editf" class="ghost small" hidden aria-label="Edit the text of an element">✎ Edit text</button>' +
      '<button id="clear" class="ghost small" hidden aria-label="Clear marks">Clear</button>' +
      '<button id="more" class="ghost small" hidden aria-label="Keep marking elements">Pick more</button>' +
      '<button id="fab">＋ Pick element</button>' +
      '</div>' +
      '<div id="sheet" role="dialog" aria-label="Element note">' +
      '<h3 id="sh-title"></h3><p class="sel" id="sh-sel"></p><p class="txt" id="sh-txt"></p>' +
      '<p class="sty" id="sh-sty"></p><ul class="list" id="sh-list" hidden></ul>' +
      '<textarea id="note" placeholder="Optional note: what looks off or what you want changed"></textarea>' +
      '<div class="row" id="sh-actions"><button id="keep">Keep picking</button><button id="copy">Copy all</button></div>' +
      '<button id="unmark" class="ghost small" hidden>Unmark element</button>' +
      '</div>' +
      '<div id="toast" role="status"></div>' +
      '<div id="fallback"><div><p>Couldn\'t copy automatically. Long-press the text and choose <b>Copy</b>.</p>' +
      '<textarea id="fallback-ta" readonly></textarea><div class="row"><button id="fallback-x">Close</button></div></div></div>' +
      '</div>';
    document.body.appendChild(host);

    ['hl', 'dragmarks', 'marks', 'banner', 'editbar', 'eb-label', 'e-cancel', 'e-save', 'editf', 'clear', 'more', 'fab', 'sheet', 'sh-title', 'sh-sel', 'sh-txt', 'sh-sty', 'sh-list', 'note', 'sh-actions', 'keep', 'copy', 'unmark', 'toast', 'fallback', 'fallback-ta', 'fallback-x'].forEach(function (id) { els[id] = shadow.getElementById(id); });
    els.editf.addEventListener('click', function () { setEditing(true); });
    els['e-cancel'].addEventListener('click', function () { cancelTextEdit(); });
    els['e-save'].addEventListener('click', function () { saveTextEdit(); });
    els.fab.addEventListener('click', onFab);
    els.clear.addEventListener('click', function () { clear(); });
    els.more.addEventListener('click', function () { setPicking(true); });
    els.keep.addEventListener('click', function () { saveNote(); closeSheet(); });
    els.copy.addEventListener('click', function () { saveNote(); copyAll(); });
    els.unmark.addEventListener('click', function () { if (activeEntry) removeEntry(activeEntry); });
    els['fallback-x'].addEventListener('click', function () { els.fallback.style.display = 'none'; });
    els.note.addEventListener('keydown', function (e) { e.stopPropagation(); });
    // Autosave: typing a note must survive picking another element or closing the sheet.
    els.note.addEventListener('input', saveNote);
    els.note.addEventListener('blur', saveNote);
    ['click', 'pointerdown', 'pointerup'].forEach(function (ev) { els.sheet.addEventListener(ev, function (e) { e.stopPropagation(); }); });
  }

  function toast(msg) {
    els.toast.textContent = msg;
    els.toast.style.display = 'block';
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { els.toast.style.display = 'none'; }, 2600);
  }

  function refreshFab() {
    if (editing) {
      els.fab.textContent = '✕ Exit';
      els.banner.textContent = EDITING_TEXT;
      els.banner.removeAttribute('hidden');
    } else if (picking) {
      els.fab.textContent = '✕ Exit';
      els.banner.removeAttribute('hidden');
      if (!drag || !drag.active) els.banner.textContent = BANNER_TEXT;
    } else {
      els.banner.setAttribute('hidden', '');
      els.fab.textContent = entries.length ? '✓ ' + entries.length + ' · Copy' : '＋ Pick element';
    }
    if (editCtx) els.banner.setAttribute('hidden', '');
    if (entries.length && !picking && !editing) {
      els.clear.removeAttribute('hidden');
      els.more.removeAttribute('hidden');
    } else {
      els.clear.setAttribute('hidden', '');
      els.more.setAttribute('hidden', '');
    }
    if (hasEditor && !picking && !editing && !entries.length && !editCtx) els.editf.removeAttribute('hidden');
    else els.editf.setAttribute('hidden', '');
  }

  function drawMarks() {
    var m = els.marks;
    while (m.firstChild) m.removeChild(m.firstChild);
    entries.forEach(function (en, i) {
      en.elements.forEach(function (item, j) {
        var r = item.el.getBoundingClientRect();
        var d = document.createElement('div');
        d.className = 'mark';
        d.style.left = r.left + 'px'; d.style.top = r.top + 'px';
        d.style.width = r.width + 'px'; d.style.height = r.height + 'px';
        var b = document.createElement('b');
        b.textContent = en.elements.length > 1 ? (i + 1) + '.' + (j + 1) : String(i + 1);
        d.appendChild(b); m.appendChild(d);
      });
    });
  }

  function drawDragMarks() {
    var m = els.dragmarks;
    while (m.firstChild) m.removeChild(m.firstChild);
    if (!drag) return;
    drag.elements.forEach(function (el) {
      var r = el.getBoundingClientRect();
      var d = document.createElement('div');
      d.className = 'drag-mark';
      d.style.left = r.left + 'px'; d.style.top = r.top + 'px';
      d.style.width = r.width + 'px'; d.style.height = r.height + 'px';
      m.appendChild(d);
    });
  }
  function clearDragMarks() {
    var m = els.dragmarks;
    if (m) while (m.firstChild) m.removeChild(m.firstChild);
  }

  function highlightFor(el) {
    if (!el || el === host) { els.hl.style.display = 'none'; return; }
    var r = el.getBoundingClientRect();
    els.hl.style.display = 'block';
    els.hl.style.left = r.left + 'px'; els.hl.style.top = r.top + 'px';
    els.hl.style.width = r.width + 'px'; els.hl.style.height = r.height + 'px';
  }

  // ---------- picking ----------
  function isOurs(t) { return t === host || (shadow && t && host.contains && host.contains(t)); }

  function targetFromEvent(e) {
    var t = e.target;
    while (t && t.nodeType !== 1) t = t.parentNode;
    if (!t || t.nodeType !== 1) return null;
    if (isOurs(t)) return null;
    return t;
  }

  function pick(el) {
    if (!el || el === document.documentElement || el === document.body) return;
    saveNote();
    var existing = findEntry(el);
    if (existing) {
      highlightFor(null);
      openSheet(existing);
      toast('Already marked — edit the note or unmark it');
      return;
    }
    var entry = { elements: [makeElement(el)], note: '' };
    entries.push(entry);
    highlightFor(null);
    drawMarks();
    openSheet(entry);
  }

  // ---------- drag multi-select ----------
  function addDragElement(el) {
    if (!drag || !el || el === document.documentElement || el === document.body || isOurs(el)) return;
    // Same-kind filter: dragging paints only elements like the one under the initial press.
    // Without it, crossing card gaps also collects wrapper/container elements and the group is noisy.
    if (el.tagName !== drag.kind.tag || (el.getAttribute('class') || '') !== drag.kind.cls) return;
    if (findEntry(el)) return;
    for (var i = 0; i < drag.elements.length; i++) if (drag.elements[i] === el) return;
    drag.elements.push(el);
    drawDragMarks();
    els.banner.textContent = 'Drag to mark several (' + drag.elements.length + ') · release to finish';
  }

  function collectAt(x, y) {
    if (!drag || !drag.active) return;
    var dx = x - drag.lastX, dy = y - drag.lastY;
    var dist = Math.sqrt(dx * dx + dy * dy);
    var steps = Math.max(1, Math.ceil(dist / 8));
    for (var i = 1; i <= steps; i++) {
      var px = drag.lastX + dx * (i / steps), py = drag.lastY + dy * (i / steps);
      var el = document.elementFromPoint(px, py);
      if (el && !isOurs(el)) addDragElement(el);
    }
    drag.lastX = x; drag.lastY = y;
  }

  function activateDrag() {
    if (!drag || drag.active) return;
    drag.active = true;
    if (drag.timer) { clearTimeout(drag.timer); drag.timer = null; }
    drag.prevUserSelect = document.documentElement.style.userSelect || '';
    document.documentElement.style.userSelect = 'none';
    highlightFor(null);
    addDragElement(drag.startTarget);
    els.banner.textContent = 'Drag to mark several · release to finish';
  }

  function cleanupDrag() {
    if (!drag) return;
    if (drag.timer) clearTimeout(drag.timer);
    try { document.documentElement.style.userSelect = drag.prevUserSelect || ''; } catch (e) {}
    drag = null;
    clearDragMarks();
    highlightFor(null);
    if (picking) els.banner.textContent = BANNER_TEXT;
  }

  function onPointerDown(e) {
    if (!picking) return;
    var t = targetFromEvent(e);
    if (!t) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    drag = {
      pointerId: e.pointerId,
      pointerType: e.pointerType || 'mouse',
      startX: e.clientX, startY: e.clientY,
      lastX: e.clientX, lastY: e.clientY,
      active: false,
      elements: [],
      startTarget: t,
      kind: { tag: t.tagName, cls: t.getAttribute('class') || '' },
      timer: null
    };
    if (drag.pointerType !== 'mouse') {
      drag.timer = setTimeout(function () {
        if (drag && !drag.active) {
          activateDrag();
          collectAt(drag.lastX, drag.lastY);
        }
      }, 320);
    }
  }

  function onPointerMove(e) {
    if (!picking) return;
    if (!drag || e.pointerId !== drag.pointerId) {
      if (!drag && e.pointerType === 'mouse') highlightFor(targetFromEvent(e));
      return;
    }
    var dx = e.clientX - drag.startX, dy = e.clientY - drag.startY;
    var dist = Math.sqrt(dx * dx + dy * dy);
    if (!drag.active) {
      if (drag.pointerType === 'mouse') {
        if (dist > 6) { e.preventDefault(); activateDrag(); collectAt(e.clientX, e.clientY); }
      } else if (dist > 8) {
        // moved before the long-press activated: let the page scroll
        if (drag.timer) clearTimeout(drag.timer);
        drag = null;
      }
      return;
    }
    if (e.cancelable) e.preventDefault();
    collectAt(e.clientX, e.clientY);
  }

  function onPointerUp(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (drag.timer) { clearTimeout(drag.timer); drag.timer = null; }
    if (!drag.active) { drag = null; return; }
    if (e.cancelable) e.preventDefault();
    e.stopPropagation();
    collectAt(e.clientX, e.clientY);
    var chosen = drag.elements.slice();
    cleanupDrag();
    suppressClick = true;
    setTimeout(function () { suppressClick = false; }, 60);
    var fresh = [];
    chosen.forEach(function (el) { if (!findEntry(el) && fresh.indexOf(el) === -1) fresh.push(el); });
    if (fresh.length === 0) {
      if (chosen.length === 1) pick(chosen[0]);
      else if (chosen.length > 1) toast('Those elements were already marked');
      return;
    }
    if (fresh.length === 1) { pick(fresh[0]); return; }
    var entry = { elements: fresh.map(makeElement), note: '' };
    entries.push(entry);
    drawMarks();
    openSheet(entry);
  }

  function onPointerCancel(e) {
    if (drag && e.pointerId === drag.pointerId) cleanupDrag();
  }

  function onTouchMove(e) {
    if (drag && drag.active && e.cancelable) e.preventDefault();
  }

  function onClick(e) {
    if (suppressClick) { suppressClick = false; e.preventDefault(); e.stopPropagation(); return; }
    if (editing) {
      var et = targetFromEvent(e);
      if (!et) return;
      // Inside the text being edited, let the browser place the caret natively.
      if (editCtx && (et === editCtx.el || editCtx.el.contains(et))) return;
      e.preventDefault(); e.stopPropagation();
      if (editCtx) return; // one text at a time: save or cancel first
      beginTextEdit(et);
      return;
    }
    if (!picking) return;
    var t = targetFromEvent(e);
    if (!t) return;
    e.preventDefault(); e.stopPropagation();
    pick(t);
  }

  function openSheet(entry) {
    if (activeEntry && activeEntry !== entry) saveNote();
    var i = entries.indexOf(entry) + 1;
    var multi = entry.elements.length > 1;
    if (multi) {
      els['sh-title'].textContent = 'Group ' + i + ' · ' + entry.elements.length + ' elements';
      els['sh-sel'].setAttribute('hidden', '');
      els['sh-txt'].setAttribute('hidden', '');
      els['sh-sty'].setAttribute('hidden', '');
      var list = els['sh-list'];
      while (list.firstChild) list.removeChild(list.firstChild);
      entry.elements.forEach(function (item, j) {
        var li = document.createElement('li');
        li.textContent = (j + 1) + ') <' + item.tag + '>' + (item.text ? ' — «' + item.text + '»' : '');
        li.title = item.selector;
        list.appendChild(li);
      });
      list.removeAttribute('hidden');
    } else {
      var el = entry.elements[0];
      els['sh-title'].textContent = 'Element ' + i + ' · <' + el.tag + '>';
      els['sh-sel'].textContent = el.selector;
      els['sh-txt'].textContent = el.text ? '«' + el.text + '»' : '(no text)';
      els['sh-sty'].textContent = el.styles;
      els['sh-sel'].removeAttribute('hidden');
      els['sh-txt'].removeAttribute('hidden');
      els['sh-sty'].removeAttribute('hidden');
      els['sh-list'].setAttribute('hidden', '');
    }
    els.note.value = entry.note || '';
    els.sheet.style.display = 'block';
    els['sh-actions'].removeAttribute('hidden');
    els.unmark.textContent = multi ? 'Unmark group (' + entry.elements.length + ')' : 'Unmark element';
    els.unmark.removeAttribute('hidden');
    activeEntry = entry;
    refreshFab();
  }

  function saveNote() {
    if (activeEntry && els.note) activeEntry.note = els.note.value.trim();
  }
  function closeSheet() {
    saveNote();
    els.sheet.style.display = 'none';
    els.note.blur();
    if (picking) refreshFab();
  }

  function removeEntry(entry) {
    var idx = entries.indexOf(entry);
    if (idx < 0) return;
    entries.splice(idx, 1);
    activeEntry = null;
    closeSheet();
    drawMarks();
    refreshFab();
    toast('Unmarked');
  }

  function setPicking(on) {
    if (on && editing) setEditing(false);
    picking = !!on;
    if (!picking) { cleanupDrag(); highlightFor(null); }
    refreshFab();
  }
  function onFab() {
    if (editing) { setEditing(false); return; }
    if (picking) { setPicking(false); closeSheet(); return; }
    if (entries.length) { copyAll(); return; }
    setPicking(true);
  }

  function clear() {
    entries.length = 0;
    activeEntry = null;
    setPicking(false);
    closeSheet();
    drawMarks();
    refreshFab();
  }

  // ---------- edit text and save it into the HTML (needs serve-edit.py) ----------
  function currentFile() {
    var p = location.pathname.replace(/^\/+/, '');
    return p || 'index.html';
  }
  function readEditToken() {
    var src = SELF && SELF.src;
    if (!src) {
      var c = document.querySelector('script[src*="__element-picker"]');
      if (c) src = c.src;
    }
    if (!src) return '';
    var m = /[?&]token=([^&#]+)/.exec(src);
    return m ? decodeURIComponent(m[1]) : '';
  }
  function setEditing(on) {
    on = !!on;
    if (on === editing) return;
    if (on) {
      if (!hasEditor) { toast('Serve the page with serve-edit.py to edit texts'); return; }
      if (editCtx) cancelTextEdit();
      picking = false;
      cleanupDrag(); highlightFor(null);
      saveNote(); closeSheet();
      editing = true;
    } else {
      if (editCtx) cancelTextEdit();
      editing = false;
    }
    refreshFab();
  }
  function beginTextEdit(el) {
    if (!el || el === document.documentElement || el === document.body) return;
    if (el.children && el.children.length) {
      toast('That element has several text pieces; tap the exact text you want to change');
      return;
    }
    var oldText = el.textContent;
    if (!oldText.trim()) { toast('That element has no text'); return; }
    if (editCtx) cancelTextEdit();
    el.setAttribute('contenteditable', 'plaintext-only');
    if (el.contentEditable !== 'plaintext-only') el.setAttribute('contenteditable', 'true');
    editCtx = {
      el: el, oldText: oldText,
      prev: { outline: el.style.outline, offset: el.style.outlineOffset, bg: el.style.backgroundColor }
    };
    el.style.outline = '2px solid #2563eb';
    el.style.outlineOffset = '2px';
    el.style.backgroundColor = '#eff6ff';
    els.editbar.removeAttribute('hidden');
    els.banner.setAttribute('hidden', '');
    els['eb-label'].textContent = 'Editing: ' + oldText.replace(/\s+/g, ' ').trim().slice(0, 24);
    try {
      el.focus({ preventScroll: true });
      var r = document.createRange();
      r.selectNodeContents(el);
      var s = window.getSelection();
      s.removeAllRanges(); s.addRange(r);
    } catch (e) {}
  }
  function finishTextEdit(el, restore) {
    if (!editCtx) return;
    if (restore) el.textContent = editCtx.oldText;
    el.removeAttribute('contenteditable');
    el.style.outline = editCtx.prev.outline;
    el.style.outlineOffset = editCtx.prev.offset;
    el.style.backgroundColor = editCtx.prev.bg;
    editCtx = null;
    els.editbar.setAttribute('hidden', '');
    refreshFab();
  }
  function cancelTextEdit() {
    if (!editCtx || editSaving) return;
    finishTextEdit(editCtx.el, true);
  }
  function saveTextEdit() {
    if (!editCtx || editSaving) return;
    var ctx = editCtx;
    var newText = String(ctx.el.textContent || '').replace(/\u00a0/g, ' ');
    if (newText === ctx.oldText) { finishTextEdit(ctx.el, false); toast('No changes'); return; }
    editSaving = true;
    els['e-save'].textContent = 'Saving…';
    els['e-cancel'].disabled = true;
    var file = currentFile();
    fetch('/__edit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Edit-Token': editToken },
      body: JSON.stringify({ file: file, old: ctx.oldText, new: newText })
    }).then(function (r) {
      return r.json().catch(function () {
        return { ok: false, message: 'Unexpected server response (' + r.status + ')' };
      });
    }).then(function (d) {
      editSaving = false;
      els['e-save'].textContent = 'Save';
      els['e-cancel'].disabled = false;
      if (editCtx === ctx) {
        if (d.ok) { finishTextEdit(ctx.el, false); toast('Saved ✓ — ' + (d.file || file)); }
        else { toast(d.message || 'Could not save'); }
      }
    }).catch(function () {
      editSaving = false;
      els['e-save'].textContent = 'Save';
      els['e-cancel'].disabled = false;
      toast('No connection to the edit server');
    });
  }

  // ---------- output ----------
  function markdown() {
    var total = totalElements();
    var v0 = entries.length ? entries[0].elements[0].viewport : '';
    var out = ['## UI feedback (' + total + (total === 1 ? ' element' : ' elements') + ')'];
    if (v0) out.push('- viewport: ' + v0);
    entries.forEach(function (en, i) {
      out.push('');
      if (en.elements.length === 1) {
        var el = en.elements[0];
        out.push('### ' + (i + 1) + '. <' + el.tag + '>' + (el.text ? ' — «' + el.text + '»' : ''));
        out.push('- selector: `' + el.selector + '`');
        out.push('- styles: ' + el.styles);
        if (el.viewport && el.viewport !== v0) out.push('- viewport: ' + el.viewport);
        out.push('- note: ' + (en.note ? en.note : '—'));
      } else {
        out.push('### ' + (i + 1) + '. Group — ' + en.elements.length + ' elements');
        out.push('- note: ' + (en.note ? en.note : '—'));
        en.elements.forEach(function (item, j) {
          out.push('- ' + (j + 1) + ') <' + item.tag + '>' + (item.text ? ' — «' + item.text + '»' : ''));
          out.push('  - selector: `' + item.selector + '`');
          out.push('  - styles: ' + item.styles);
          if (item.viewport && item.viewport !== v0) out.push('  - viewport: ' + item.viewport);
        });
      }
    });
    return out.join('\n');
  }

  function copyText(text) {
    lastCopied = text;
    return new Promise(function (resolve) {
      function legacy() {
        try {
          var ta = document.createElement('textarea');
          ta.value = text;
          ta.setAttribute('readonly', '');
          ta.style.cssText = 'position:fixed;left:-9999px;top:0';
          document.body.appendChild(ta);
          ta.focus(); ta.select(); ta.setSelectionRange(0, ta.value.length);
          var ok = false;
          try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
          document.body.removeChild(ta);
          resolve(ok);
        } catch (err2) { resolve(false); }
      }
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).then(function () { resolve(true); }, legacy);
      } else {
        legacy();
      }
    });
  }

  function copyAll() {
    saveNote();
    if (!entries.length) return false;
    var md = markdown();
    copyText(md).then(function (ok) {
      if (ok) {
        closeSheet();
        toast('Copied ✓ — paste it in the chat');
        setPicking(false);
      } else {
        els.sheet.style.display = 'none';
        els.fallback.style.display = 'flex';
        els['fallback-ta'].value = md;
        els['fallback-ta'].focus();
        els['fallback-ta'].select();
      }
      refreshFab();
    });
    return md;
  }

  // ---------- global events ----------
  function init() {
    buildUi();
    refreshFab();
    document.addEventListener('click', onClick, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('pointermove', onPointerMove, { passive: false });
    document.addEventListener('pointerup', onPointerUp, true);
    document.addEventListener('pointercancel', onPointerCancel, true);
    document.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('scroll', function () {
      if (entries.length) drawMarks();
      if (drag && drag.active) drawDragMarks();
      highlightFor(null);
    }, { passive: true });
    window.addEventListener('resize', function () { if (entries.length) drawMarks(); if (drag && drag.active) drawDragMarks(); });
    document.addEventListener('keydown', function (e) {
      if (editing && editCtx) {
        if (e.key === 'Escape') { e.preventDefault(); cancelTextEdit(); return; }
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); saveTextEdit(); return; }
      }
      if (e.key === 'Escape' && editing) { setEditing(false); return; }
      if (e.key === 'Escape' && picking) setPicking(false);
    });
    editToken = readEditToken();
    if (editToken) {
      fetch('/__edit/ping', { cache: 'no-store' }).then(function (r) {
        if (r.ok) { hasEditor = true; refreshFab(); }
      }).catch(function () {});
    }
  }

  window.ElementPicker = {
    state: function () {
      return {
        picking: picking, entries: entries.length, elements: totalElements(),
        groups: entries.filter(function (e) { return e.elements.length > 1; }).length,
        lastCopied: lastCopied,
        sheetOpen: els.sheet ? getComputedStyle(els.sheet).display !== 'none' : false,
        editing: editing,
        hasEditor: hasEditor,
        editingText: editCtx ? editCtx.oldText : null,
        markdown: entries.length ? markdown() : ''
      };
    },
    markdown: markdown,
    pick: pick,
    setPicking: setPicking,
    setEditing: setEditing,
    saveTextEdit: saveTextEdit,
    cancelTextEdit: cancelTextEdit,
    copyAll: copyAll,
    clear: clear,
    version: '1.3.0'
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
