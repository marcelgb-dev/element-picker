// Real-browser QA for element-picker (headless Chromium, mobile viewport).
// Usage: npm i puppeteer-core
//        node qa-picker.js
//        CHROME=/path/to/chrome          (optional; defaults to ~/.local/share/chrome-headless/chrome)
//        PAGE=file:///path/to/demo.html  (optional; defaults to ./demo.html)
//        SHOTS=/path/dir                 (optional: saves qa-sheet.png / qa-idle.png)
const path = require('path');
const puppeteer = require('puppeteer-core');
const CHROME = process.env.CHROME || path.join(process.env.HOME, '.local/share/chrome-headless/chrome');
const PAGE = process.env.PAGE || 'file://' + path.join(__dirname, 'demo.html');
const SHOTS = process.env.SHOTS || '';

(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: true,
    args: ['--no-sandbox', '--disable-gpu']
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

  await page.goto(PAGE, { waitUntil: 'load' });
  await page.waitForFunction(() => window.ElementPicker && window.ElementPicker.version);

  const centerOf = async (shadowId) => page.evaluate((id) => {
    const el = document.getElementById('element-picker-host').shadowRoot.getElementById(id);
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return null;
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, shadowId);
  const centerOfSel = async (sel) => page.evaluate((s) => {
    const el = document.querySelector(s); if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, sel);
  // point in the padding (corner) to mark the container rather than a child
  const cornerOfSel = async (sel) => page.evaluate((s) => {
    const el = document.querySelector(s); if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    return { x: r.left + 6, y: r.top + 6 };
  }, sel);
  const tap = async (p) => { await page.touchscreen.tap(Math.round(p.x), Math.round(p.y)); await new Promise(r => setTimeout(r, 250)); };
  const state = () => page.evaluate(() => window.ElementPicker.state());
  const setNote = (v) => page.evaluate((val) => {
    document.getElementById('element-picker-host').shadowRoot.getElementById('note').value = val;
  }, v);

  let ok = 0, fail = 0;
  const check = (name, cond, extra) => { if (cond) { ok++; console.log('  ✓', name); } else { fail++; console.log('  ✗', name, extra || ''); } };

  // 1. Tapping the page outside pick mode marks nothing
  await tap(await centerOfSel('h1'));
  check('plain tap marks nothing', (await state()).entries === 0);

  // 2. Open pick mode with the floating button
  await tap(await centerOf('fab'));
  let st = await state();
  check('FAB turns pick mode on', st.picking === true, JSON.stringify(st));
  const bannerVisible = await page.evaluate(() => {
    const sr = document.getElementById('element-picker-host').shadowRoot;
    return !sr.getElementById('banner').hasAttribute('hidden');
  });
  check('banner visible in pick mode', bannerVisible);

  // 3. Tap the h1 → sheet
  await tap(await centerOfSel('h1'));
  st = await state();
  check('first element marked', st.entries === 1 && st.sheetOpen === true, JSON.stringify(st));
  let sheetInfo = await page.evaluate(() => {
    const sr = document.getElementById('element-picker-host').shadowRoot;
    return { sel: sr.getElementById('sh-sel').textContent, sty: sr.getElementById('sh-sty').textContent, title: sr.getElementById('sh-title').textContent };
  });
  check('h1 selector', /h1/.test(sheetInfo.sel), sheetInfo.sel);
  check('sheet title says Element 1', /^Element 1 · <h1>$/.test(sheetInfo.title), sheetInfo.title);
  check('styles include font and color', /font /.test(sheetInfo.sty) && /color /.test(sheetInfo.sty), sheetInfo.sty.slice(0, 120));
  check('h1 styles have no noise (no radius/gap/border/transparent background)',
    !/radius 0px/.test(sheetInfo.sty) && !/gap normal/.test(sheetInfo.sty) && !/border 0px/.test(sheetInfo.sty) && !/background rgba\(0, 0, 0, 0\)/.test(sheetInfo.sty), sheetInfo.sty);

  // 4. Type a note and "Keep picking"
  await setNote('The headline is too big on mobile');
  await tap(await centerOf('keep'));
  st = await state();
  check('keep picking: sheet closes and stays in pick mode', st.sheetOpen === false && st.picking === true, JSON.stringify(st));

  // 5. Tap a card (it has background, border and radius that should show up)
  await tap(await cornerOfSel('.card:nth-child(1)'));
  st = await state();
  check('second element marked', st.entries === 2 && st.sheetOpen === true, JSON.stringify(st));
  sheetInfo = await page.evaluate(() => {
    const sr = document.getElementById('element-picker-host').shadowRoot;
    return { sel: sr.getElementById('sh-sel').textContent, sty: sr.getElementById('sh-sty').textContent };
  });
  check('card styles with background/border/radius/padding',
    /background rgb\(255, 255, 255\)/.test(sheetInfo.sty) && /border 1px solid/.test(sheetInfo.sty) &&
    /radius 14px/.test(sheetInfo.sty) && /padding 18px/.test(sheetInfo.sty), sheetInfo.sty);
  await setNote('The first plan should be 7€');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'qa-sheet.png') });

  // 6. DEDUPE: keep picking and tap the same card again
  await tap(await centerOf('keep'));
  await tap(await cornerOfSel('.card:nth-child(1)'));
  st = await state();
  check('repeating an element creates no duplicate', st.entries === 2 && st.sheetOpen === true, JSON.stringify(st));
  const keptNote = await page.evaluate(() => {
    const sr = document.getElementById('element-picker-host').shadowRoot;
    return { note: sr.getElementById('note').value, title: sr.getElementById('sh-title').textContent };
  });
  check('on repeat the sheet keeps the previous note', keptNote.note === 'The first plan should be 7€', JSON.stringify(keptNote));
  check('on repeat the title says Element 2', /Element 2/.test(keptNote.title), keptNote.title);

  // 6b. Unmark an already-marked element (one click, no confirm)
  await tap(await centerOf('keep'));
  await tap(await centerOfSel('h1'));
  st = await state();
  check('tapping a marked element opens its sheet without duplicating', st.entries === 2 && st.sheetOpen === true, JSON.stringify(st));
  const markedInfo = await page.evaluate(() => {
    const sr = document.getElementById('element-picker-host').shadowRoot;
    return {
      title: sr.getElementById('sh-title').textContent,
      note: sr.getElementById('note').value,
      unmarkHidden: sr.getElementById('unmark').hasAttribute('hidden'),
      unmarkText: sr.getElementById('unmark').textContent
    };
  });
  check('marked element sheet keeps its note and offers unmark',
    /Element 1/.test(markedInfo.title) && markedInfo.note === 'The headline is too big on mobile' &&
    !markedInfo.unmarkHidden && /Unmark/.test(markedInfo.unmarkText), JSON.stringify(markedInfo));
  await tap(await centerOf('unmark'));
  st = await state();
  const markCount = await page.evaluate(() => document.getElementById('element-picker-host').shadowRoot.querySelectorAll('.mark').length);
  check('unmark removes the element on first click',
    st.entries === 1 && st.elements === 1 && st.sheetOpen === false && st.picking === true && markCount === 1,
    JSON.stringify(st) + ' marks=' + markCount);

  // Re-mark the h1 to continue with the copy test
  await tap(await centerOfSel('h1'));
  await setNote('The headline is too big on mobile');
  st = await state();
  check('re-marking after unmark creates a new entry', st.entries === 2 && st.sheetOpen === true, JSON.stringify(st));

  // 7. Copy all
  await tap(await centerOf('copy'));
  await new Promise(r => setTimeout(r, 400));
  st = await state();
  check('copy all: 2 entries, sheet closed and pick mode off',
    st.entries === 2 && st.picking === false && st.sheetOpen === false, JSON.stringify(st));
  check('header with a single viewport line', /^## UI feedback \(2 elements\)\n- viewport: 390×844\n/.test(st.lastCopied), st.lastCopied.slice(0, 120));
  check('viewport is not repeated per element', (st.lastCopied.match(/- viewport:/g) || []).length === 1);
  check('note 1 in the output', st.lastCopied.indexOf('The headline is too big on mobile') >= 0);
  check('note 2 in the output', st.lastCopied.indexOf('The first plan should be 7€') >= 0);
  check('card selector present', /selector: `.*article\.card:nth-of-type\(1\)`/.test(st.lastCopied), st.lastCopied);
  console.log('\n--- COPIED OUTPUT ---\n' + st.lastCopied + '\n--- END ---\n');

  // 8. With marks and no pick mode, the FAB copies again
  const fabTxt = await page.evaluate(() => document.getElementById('element-picker-host').shadowRoot.getElementById('fab').textContent);
  check('FAB shows the counter', /2/.test(fabTxt), fabTxt);
  await tap(await centerOf('fab'));
  await new Promise(r => setTimeout(r, 300));
  check('FAB with marks copies again', /2 elements/.test((await state()).lastCopied));

  // 8b. With marks and no pick mode, "Pick more" reopens editing (so elements can be unmarked)
  const moreInfo = await page.evaluate(() => {
    const sr = document.getElementById('element-picker-host').shadowRoot;
    return { hidden: sr.getElementById('more').hasAttribute('hidden'), text: sr.getElementById('more').textContent };
  });
  check('with marks and no pick mode "Pick more" appears', !moreInfo.hidden && /Pick more/.test(moreInfo.text), JSON.stringify(moreInfo));
  await tap(await centerOf('more'));
  check('"Pick more" turns pick mode on', (await state()).picking === true);
  await tap(await centerOf('fab'));
  check('"Exit" turns pick mode off', (await state()).picking === false);

  // 9. Clear
  await tap(await centerOf('clear'));
  st = await state();
  check('clear leaves 0', st.entries === 0 && st.picking === false, JSON.stringify(st));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'qa-idle.png') });

  // 10. Drag to mark a group (long-press + touch)
  await tap(await centerOf('fab'));
  st = await state();
  check('FAB reopens pick mode after clear', st.picking === true, JSON.stringify(st));
  const pts = await page.evaluate(() => {
    const cont = document.querySelector('.cards');
    cont.scrollIntoView({ block: 'start' });
    return Array.from(document.querySelectorAll('.price')).map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
  });
  const client = await page.target().createCDPSession();
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pts[0].x, y: pts[0].y, id: 1 }] });
  await new Promise(r => setTimeout(r, 420));
  for (let i = 1; i <= 12; i++) {
    const t = i / 12;
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: pts[0].x + (pts[2].x - pts[0].x) * t, y: pts[0].y + (pts[2].y - pts[0].y) * t, id: 1 }] });
    await new Promise(r => setTimeout(r, 18));
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await new Promise(r => setTimeout(r, 350));
  st = await state();
  const groupInfo = await page.evaluate(() => {
    const sr = document.getElementById('element-picker-host').shadowRoot;
    return {
      title: sr.getElementById('sh-title').textContent,
      items: sr.querySelectorAll('#sh-list li').length,
      selHidden: sr.getElementById('sh-sel').hasAttribute('hidden'),
      unmarkText: sr.getElementById('unmark').textContent
    };
  });
  check('drag marks a group of 3', st.entries === 1 && st.elements === 3 && st.groups === 1 && st.sheetOpen === true, JSON.stringify(st));
  check('group sheet: title, list and unmark label', /^Group 1 · 3 elements$/.test(groupInfo.title) && groupInfo.items === 3 && groupInfo.selHidden && /Unmark group \(3\)/.test(groupInfo.unmarkText), JSON.stringify(groupInfo));
  await setNote("The three prices don't line up");
  await tap(await centerOf('copy'));
  await new Promise(r => setTimeout(r, 400));
  st = await state();
  check('copy group: header of 3 elements', /^## UI feedback \(3 elements\)/.test(st.lastCopied), st.lastCopied.slice(0, 80));
  check('copy group: Group block with note and 3 selectors',
    /### 1\. Group — 3 elements/.test(st.lastCopied) &&
    /- note: The three prices don't line up/.test(st.lastCopied) &&
    (st.lastCopied.match(/selector: `.*> div\.price`/g) || []).length === 3, st.lastCopied);
  await tap(await centerOf('clear'));
  st = await state();
  check('clear after group leaves 0', st.entries === 0 && st.elements === 0 && st.picking === false, JSON.stringify(st));

  // 10b. Autosave: a note survives picking another element without pressing Keep/Copy first
  await tap(await centerOf('fab'));
  await tap(await centerOfSel('.price'));
  await page.evaluate(() => {
    const ta = document.getElementById('element-picker-host').shadowRoot.getElementById('note');
    ta.value = 'Nota que debe sobrevivir';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.evaluate(() => window.ElementPicker.pick(document.querySelectorAll('.price')[1]));
  await new Promise(r => setTimeout(r, 200));
  st = await state();
  check('note autosaves when picking another element', /- note: Nota que debe sobrevivir/.test(st.markdown), st.markdown);
  await page.evaluate(() => window.ElementPicker.setPicking(false)); // Clear is only shown outside pick mode
  await new Promise(r => setTimeout(r, 100));
  await tap(await centerOf('clear'));

  // 11. No console errors
  check('no JS errors', errors.length === 0, errors.join(' | '));

  console.log(`\nRESULT: ${ok} ok, ${fail} fail`);
  await browser.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('QA crashed:', e); process.exit(2); });
