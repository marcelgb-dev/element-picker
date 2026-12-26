/* element-picker.js — señala elementos de la página y copia el feedback (selector + estilos + texto).
 * Uso: <script src="element-picker.js"></script>  (sin dependencias, funciona en escritorio y móvil)
 * v1.1.1 — clic en elemento marcado para desmarcar (directo) y arrastre para marcar un grupo.
 * Marcel / Doorman — MIT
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
  var BANNER_TEXT = 'Toca un elemento o mantén y arrastra para marcar varios · ✕ Salir para terminar';

  // ---------- utilidades ----------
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
    if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') bits.push('fondo ' + bg);
    if (n(cs.padding) !== '0px') bits.push('padding ' + n(cs.padding));
    if (n(cs.margin) !== '0px') bits.push('margin ' + n(cs.margin));
    if (cs.borderTopStyle !== 'none' && parseFloat(cs.borderTopWidth) > 0) {
      bits.push('borde ' + cs.borderTopWidth + ' ' + cs.borderTopStyle + ' ' + cs.borderTopColor);
    }
    if (n(cs.borderRadius) !== '0px') bits.push('radius ' + n(cs.borderRadius));
    bits.push('display ' + cs.display);
    if (cs.gap && cs.gap !== 'normal') bits.push('gap ' + cs.gap);
    if (cs.textAlign && cs.textAlign !== 'start') bits.push('align ' + cs.textAlign);
    if (cs.letterSpacing && cs.letterSpacing !== 'normal') bits.push('letter-spacing ' + cs.letterSpacing);
    if (cs.textTransform && cs.textTransform !== 'none') bits.push('transf ' + cs.textTransform);
    if (cs.boxShadow && cs.boxShadow !== 'none') bits.push('sombra ' + cs.boxShadow);
    if (cs.opacity && cs.opacity !== '1') bits.push('opacity ' + cs.opacity);
    bits.push('caja ' + Math.round(r.width) + 'x' + Math.round(r.height) +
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

  // ---------- UI (shadow DOM, aislada de la página) ----------
  var CSS_TEXT = [
    ':host{all:initial}',
    '*{box-sizing:border-box}',
    '[hidden]{display:none!important}',
    '.ui{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:14px;line-height:1.35;color:#111}',
    '#fabwrap,#sheet,#banner,#toast,#copia{pointer-events:auto}',
    'button{font:inherit;cursor:pointer;border:0;border-radius:999px;padding:10px 16px;background:#111;color:#fff;box-shadow:0 4px 14px rgba(0,0,0,.25)}',
    'button.ghost{background:#fff;color:#111;border:1px solid #d4d4d8;box-shadow:0 2px 8px rgba(0,0,0,.15)}',
    'button.small{padding:7px 12px;font-size:13px}',
    '#fabwrap{position:fixed;right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));display:flex;gap:8px;align-items:center;z-index:3}',
    '#banner{position:fixed;top:calc(10px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);background:#111;color:#fff;padding:8px 14px;border-radius:999px;font-size:13px;z-index:3;box-shadow:0 4px 14px rgba(0,0,0,.3);max-width:92vw;text-align:center}',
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
    '#sheet #desmarcar{width:100%;margin-top:8px}',
    '#toast{position:fixed;left:50%;bottom:calc(78px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);background:#111;color:#fff;padding:9px 16px;border-radius:999px;font-size:13px;z-index:5;display:none;max-width:92vw;text-align:center;box-shadow:0 4px 14px rgba(0,0,0,.3)}',
    '#copia{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:6;display:none;align-items:flex-end}',
    '#copia div{background:#fff;width:100%;border-radius:16px 16px 0 0;padding:14px 14px calc(14px + env(safe-area-inset-bottom,0px))}',
    '#copia textarea{width:100%;height:34vh;border:1px solid #d4d4d8;border-radius:10px;padding:8px;font:12px/1.4 ui-monospace,monospace;color:#111;margin:8px 0}',
    '#copia p{margin:0;font-size:13px;color:#3f3f46}'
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
      '<div id="fabwrap">' +
      '<button id="clear" class="ghost small" hidden aria-label="Limpiar marcas">Limpiar</button>' +
      '<button id="more" class="ghost small" hidden aria-label="Seguir marcando elementos">Marcar más</button>' +
      '<button id="fab">＋ Señalar elemento</button>' +
      '</div>' +
      '<div id="sheet" role="dialog" aria-label="Nota del elemento">' +
      '<h3 id="sh-title"></h3><p class="sel" id="sh-sel"></p><p class="txt" id="sh-txt"></p>' +
      '<p class="sty" id="sh-sty"></p><ul class="list" id="sh-list" hidden></ul>' +
      '<textarea id="note" placeholder="Nota opcional: qué te chirría o qué quieres cambiar"></textarea>' +
      '<div class="row" id="sh-actions"><button id="seguir">Seguir marcando</button><button id="copiar">Copiar todo</button></div>' +
      '<button id="desmarcar" class="ghost small" hidden>Desmarcar elemento</button>' +
      '</div>' +
      '<div id="toast" role="status"></div>' +
      '<div id="copia"><div><p>No pude copiar solo. Mantén pulsado el texto y elige <b>Copiar</b>.</p>' +
      '<textarea id="copia-ta" readonly></textarea><div class="row"><button id="copia-x">Cerrar</button></div></div></div>' +
      '</div>';
    document.body.appendChild(host);

    ['hl', 'dragmarks', 'marks', 'banner', 'clear', 'more', 'fab', 'sheet', 'sh-title', 'sh-sel', 'sh-txt', 'sh-sty', 'sh-list', 'note', 'sh-actions', 'seguir', 'copiar', 'desmarcar', 'toast', 'copia', 'copia-ta', 'copia-x'].forEach(function (id) { els[id] = shadow.getElementById(id); });
    els.fab.addEventListener('click', onFab);
    els.clear.addEventListener('click', function () { clear(); });
    els.more.addEventListener('click', function () { setPicking(true); });
    els.seguir.addEventListener('click', function () { saveNote(); closeSheet(); });
    els.copiar.addEventListener('click', function () { saveNote(); copyAll(); });
    els.desmarcar.addEventListener('click', function () { if (activeEntry) removeEntry(activeEntry); });
    els['copia-x'].addEventListener('click', function () { els.copia.style.display = 'none'; });
    els.note.addEventListener('keydown', function (e) { e.stopPropagation(); });
    ['click', 'pointerdown', 'pointerup'].forEach(function (ev) { els.sheet.addEventListener(ev, function (e) { e.stopPropagation(); }); });
  }

  function toast(msg) {
    els.toast.textContent = msg;
    els.toast.style.display = 'block';
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { els.toast.style.display = 'none'; }, 2600);
  }

  function refreshFab() {
    if (picking) {
      els.fab.textContent = '✕ Salir';
      els.banner.removeAttribute('hidden');
      if (!drag || !drag.active) els.banner.textContent = BANNER_TEXT;
    } else {
      els.banner.setAttribute('hidden', '');
      els.fab.textContent = entries.length ? '✓ ' + entries.length + ' · Copiar' : '＋ Señalar elemento';
    }
    if (entries.length && !picking) {
      els.clear.removeAttribute('hidden');
      els.more.removeAttribute('hidden');
    } else {
      els.clear.setAttribute('hidden', '');
      els.more.setAttribute('hidden', '');
    }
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
    var existing = findEntry(el);
    if (existing) {
      highlightFor(null);
      openSheet(existing);
      toast('Ya estaba marcado — edita la nota o desmárcalo');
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
    els.banner.textContent = 'Arrastra para marcar varios (' + drag.elements.length + ') · suelta para terminar';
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
    els.banner.textContent = 'Arrastra para marcar varios · suelta para terminar';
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
      else if (chosen.length > 1) toast('Los elementos ya estaban marcados');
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
    if (!picking) return;
    var t = targetFromEvent(e);
    if (!t) return;
    e.preventDefault(); e.stopPropagation();
    pick(t);
  }

  function openSheet(entry) {
    var i = entries.indexOf(entry) + 1;
    var multi = entry.elements.length > 1;
    if (multi) {
      els['sh-title'].textContent = 'Grupo ' + i + ' · ' + entry.elements.length + ' elementos';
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
      els['sh-title'].textContent = 'Elemento ' + i + ' · <' + el.tag + '>';
      els['sh-sel'].textContent = el.selector;
      els['sh-txt'].textContent = el.text ? '«' + el.text + '»' : '(sin texto)';
      els['sh-sty'].textContent = el.styles;
      els['sh-sel'].removeAttribute('hidden');
      els['sh-txt'].removeAttribute('hidden');
      els['sh-sty'].removeAttribute('hidden');
      els['sh-list'].setAttribute('hidden', '');
    }
    els.note.value = entry.note || '';
    els.sheet.style.display = 'block';
    els['sh-actions'].removeAttribute('hidden');
    els.desmarcar.textContent = multi ? 'Desmarcar grupo (' + entry.elements.length + ')' : 'Desmarcar elemento';
    els.desmarcar.removeAttribute('hidden');
    activeEntry = entry;
    refreshFab();
  }

  function saveNote() {
    if (activeEntry && els.note) activeEntry.note = els.note.value.trim();
  }
  function closeSheet() {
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
    toast('Desmarcado');
  }

  function setPicking(on) {
    picking = !!on;
    if (!picking) { cleanupDrag(); highlightFor(null); }
    refreshFab();
  }
  function onFab() {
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

  // ---------- salida ----------
  function markdown() {
    var total = totalElements();
    var v0 = entries.length ? entries[0].elements[0].viewport : '';
    var out = ['## Feedback de UI (' + total + (total === 1 ? ' elemento' : ' elementos') + ')'];
    if (v0) out.push('- viewport: ' + v0);
    entries.forEach(function (en, i) {
      out.push('');
      if (en.elements.length === 1) {
        var el = en.elements[0];
        out.push('### ' + (i + 1) + '. <' + el.tag + '>' + (el.text ? ' — «' + el.text + '»' : ''));
        out.push('- selector: `' + el.selector + '`');
        out.push('- estilos: ' + el.styles);
        if (el.viewport && el.viewport !== v0) out.push('- viewport: ' + el.viewport);
        out.push('- nota: ' + (en.note ? en.note : '—'));
      } else {
        out.push('### ' + (i + 1) + '. Grupo — ' + en.elements.length + ' elementos');
        out.push('- nota: ' + (en.note ? en.note : '—'));
        en.elements.forEach(function (item, j) {
          out.push('- ' + (j + 1) + ') <' + item.tag + '>' + (item.text ? ' — «' + item.text + '»' : ''));
          out.push('  - selector: `' + item.selector + '`');
          out.push('  - estilos: ' + item.styles);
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
    if (!entries.length) return false;
    var md = markdown();
    copyText(md).then(function (ok) {
      if (ok) {
        closeSheet();
        toast('Copiado ✓ — pégalo en el chat');
        setPicking(false);
      } else {
        els.sheet.style.display = 'none';
        els.copia.style.display = 'flex';
        els['copia-ta'].value = md;
        els['copia-ta'].focus();
        els['copia-ta'].select();
      }
      refreshFab();
    });
    return md;
  }

  // ---------- eventos globales ----------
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
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && picking) setPicking(false); });
  }

  window.ElementPicker = {
    state: function () {
      return {
        picking: picking, entries: entries.length, elements: totalElements(),
        groups: entries.filter(function (e) { return e.elements.length > 1; }).length,
        lastCopied: lastCopied,
        sheetOpen: els.sheet ? getComputedStyle(els.sheet).display !== 'none' : false,
        markdown: entries.length ? markdown() : ''
      };
    },
    markdown: markdown,
    pick: pick,
    setPicking: setPicking,
    copyAll: copyAll,
    clear: clear,
    version: '1.1.1'
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
