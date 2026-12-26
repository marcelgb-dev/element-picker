// QA real en Chromium headless (móvil) para element-picker.
// Uso:  npm i puppeteer-core
//       node qa-picker.js
//       CHROME=/ruta/a/chrome (opcional; por defecto ~/.local/share/chrome-headless/chrome)
//       PAGE=file:///ruta/demo.html (opcional; por defecto ./demo.html)
//       SHOTS=/ruta/dir                               (opcional: guarda capturas qa-sheet.png / qa-idle.png)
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
  // punto en el padding (esquina) para marcar el contenedor y no un hijo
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

  // 1. Tocar la página sin modo pick no crea marcas
  await tap(await centerOfSel('h1'));
  check('tap normal no marca nada', (await state()).entries === 0);

  // 2. Abrir modo pick con el botón flotante
  await tap(await centerOf('fab'));
  let st = await state();
  check('FAB activa modo pick', st.picking === true, JSON.stringify(st));
  const bannerVisible = await page.evaluate(() => {
    const sr = document.getElementById('element-picker-host').shadowRoot;
    return !sr.getElementById('banner').hasAttribute('hidden');
  });
  check('banner visible en modo pick', bannerVisible);

  // 3. Tocar el h1 → ficha + hoja
  await tap(await centerOfSel('h1'));
  st = await state();
  check('primer elemento marcado', st.entries === 1 && st.sheetOpen === true, JSON.stringify(st));
  let sheetInfo = await page.evaluate(() => {
    const sr = document.getElementById('element-picker-host').shadowRoot;
    return { sel: sr.getElementById('sh-sel').textContent, sty: sr.getElementById('sh-sty').textContent };
  });
  check('selector del h1', /h1/.test(sheetInfo.sel), sheetInfo.sel);
  check('estilos con font y color', /font /.test(sheetInfo.sty) && /color /.test(sheetInfo.sty), sheetInfo.sty.slice(0, 120));
  check('estilos del h1 sin ruido (sin radius/gap/borde/fondo transparente)',
    !/radius 0px/.test(sheetInfo.sty) && !/gap normal/.test(sheetInfo.sty) && !/borde 0px/.test(sheetInfo.sty) && !/fondo rgba\(0, 0, 0, 0\)/.test(sheetInfo.sty), sheetInfo.sty);

  // 4. Escribir nota y "Seguir marcando"
  await setNote('El titular es demasiado grande en móvil');
  await tap(await centerOf('seguir'));
  st = await state();
  check('seguir marcando: hoja cerrada y sigue en pick', st.sheetOpen === false && st.picking === true, JSON.stringify(st));

  // 5. Tocar una tarjeta (tiene fondo, borde y radius que sí deben salir)
  await tap(await cornerOfSel('.tarjeta:nth-child(1)'));
  st = await state();
  check('segundo elemento marcado', st.entries === 2 && st.sheetOpen === true, JSON.stringify(st));
  sheetInfo = await page.evaluate(() => {
    const sr = document.getElementById('element-picker-host').shadowRoot;
    return { sel: sr.getElementById('sh-sel').textContent, sty: sr.getElementById('sh-sty').textContent };
  });
  check('estilos de tarjeta con fondo/borde/radius/padding',
    /fondo rgb\(255, 255, 255\)/.test(sheetInfo.sty) && /borde 1px solid/.test(sheetInfo.sty) &&
    /radius 14px/.test(sheetInfo.sty) && /padding 18px/.test(sheetInfo.sty), sheetInfo.sty);
  await setNote('El primer plan deberían ser 7€');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'qa-sheet.png') });

  // 6. DEDUPE: seguir marcando y volver a tocar la misma tarjeta
  await tap(await centerOf('seguir'));
  await tap(await cornerOfSel('.tarjeta:nth-child(1)'));
  st = await state();
  check('repetir elemento no crea duplicado', st.entries === 2 && st.sheetOpen === true, JSON.stringify(st));
  const keptNote = await page.evaluate(() => {
    const sr = document.getElementById('element-picker-host').shadowRoot;
    return { note: sr.getElementById('note').value, title: sr.getElementById('sh-title').textContent };
  });
  check('al repetir, la hoja conserva la nota anterior', keptNote.note === 'El primer plan deberían ser 7€', JSON.stringify(keptNote));
  check('al repetir, el título dice elemento 2', /Elemento 2/.test(keptNote.title), keptNote.title);

  // 6b. Desmarcar un elemento ya marcado (un clic, sin confirmación)
  await tap(await centerOf('seguir'));
  await tap(await centerOfSel('h1'));
  st = await state();
  check('clic en marcado abre su ficha sin duplicar', st.entries === 2 && st.sheetOpen === true, JSON.stringify(st));
  const markedInfo = await page.evaluate(() => {
    const sr = document.getElementById('element-picker-host').shadowRoot;
    return {
      title: sr.getElementById('sh-title').textContent,
      note: sr.getElementById('note').value,
      desmarcarHidden: sr.getElementById('desmarcar').hasAttribute('hidden'),
      desmarcarText: sr.getElementById('desmarcar').textContent
    };
  });
  check('ficha del marcado conserva nota y ofrece desmarcar',
    /Elemento 1/.test(markedInfo.title) && markedInfo.note === 'El titular es demasiado grande en móvil' &&
    !markedInfo.desmarcarHidden && /Desmarcar/.test(markedInfo.desmarcarText), JSON.stringify(markedInfo));
  await tap(await centerOf('desmarcar'));
  st = await state();
  const markCount = await page.evaluate(() => document.getElementById('element-picker-host').shadowRoot.querySelectorAll('.mark').length);
  check('desmarcar borra el elemento al primer clic',
    st.entries === 1 && st.elements === 1 && st.sheetOpen === false && st.picking === true && markCount === 1,
    JSON.stringify(st) + ' marks=' + markCount);

  // Re-marcar el h1 para seguir con la prueba de copiar
  await tap(await centerOfSel('h1'));
  await setNote('El titular es demasiado grande en móvil');
  st = await state();
  check('re-marcar tras desmarcar crea entrada nueva', st.entries === 2 && st.sheetOpen === true, JSON.stringify(st));

  // 7. Copiar todo
  await tap(await centerOf('copiar'));
  await new Promise(r => setTimeout(r, 400));
  st = await state();
  check('copiar todo: 2 entradas, hoja cerrada y pick apagado',
    st.entries === 2 && st.picking === false && st.sheetOpen === false, JSON.stringify(st));
  check('cabecera con viewport único', /^## Feedback de UI \(2 elementos\)\n- viewport: 390×844\n/.test(st.lastCopied), st.lastCopied.slice(0, 120));
  check('viewport no se repite por elemento', (st.lastCopied.match(/- viewport:/g) || []).length === 1);
  check('nota 1 en la salida', st.lastCopied.indexOf('El titular es demasiado grande en móvil') >= 0);
  check('nota 2 en la salida', st.lastCopied.indexOf('El primer plan deberían ser 7€') >= 0);
  check('selector de la tarjeta presente', /selector: `.*article\.tarjeta:nth-of-type\(1\)`/.test(st.lastCopied), st.lastCopied);
  console.log('\n--- SALIDA COPIADA ---\n' + st.lastCopied + '\n--- FIN ---\n');

  // 8. Con marcas y sin pick, el FAB copia de nuevo
  const fabTxt = await page.evaluate(() => document.getElementById('element-picker-host').shadowRoot.getElementById('fab').textContent);
  check('FAB muestra contador', /2/.test(fabTxt), fabTxt);
  await tap(await centerOf('fab'));
  await new Promise(r => setTimeout(r, 300));
  check('FAB con marcas vuelve a copiar', /2 elementos/.test((await state()).lastCopied));

  // 8b. Con marcas y sin modo pick, "Marcar más" reabre la edición (para poder desmarcar)
  const moreInfo = await page.evaluate(() => {
    const sr = document.getElementById('element-picker-host').shadowRoot;
    return { hidden: sr.getElementById('more').hasAttribute('hidden'), text: sr.getElementById('more').textContent };
  });
  check('con marcas y sin pick aparece Marcar más', !moreInfo.hidden && /Marcar más/.test(moreInfo.text), JSON.stringify(moreInfo));
  await tap(await centerOf('more'));
  check('Marcar más reactiva modo pick', (await state()).picking === true);
  await tap(await centerOf('fab'));
  check('Salir apaga modo pick', (await state()).picking === false);

  // 9. Limpiar
  await tap(await centerOf('clear'));
  st = await state();
  check('limpiar deja 0', st.entries === 0 && st.picking === false, JSON.stringify(st));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'qa-idle.png') });

  // 10. Arrastrar para marcar un grupo (long-press + touch)
  await tap(await centerOf('fab'));
  st = await state();
  check('FAB reabre modo pick tras limpiar', st.picking === true, JSON.stringify(st));
  const pts = await page.evaluate(() => {
    const cont = document.querySelector('.tarjetas');
    cont.scrollIntoView({ block: 'start' });
    return Array.from(document.querySelectorAll('.precio')).map((el) => {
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
      selHidden: sr.getElementById('sh-sel').hasAttribute('hidden')
    };
  });
  check('drag marca un grupo de 3', st.entries === 1 && st.elements === 3 && st.groups === 1 && st.sheetOpen === true, JSON.stringify(st));
  check('ficha de grupo: título y lista', /Grupo 1 · 3 elementos/.test(groupInfo.title) && groupInfo.items === 3 && groupInfo.selHidden, JSON.stringify(groupInfo));
  await setNote('Los tres precios no se alinean');
  await tap(await centerOf('copiar'));
  await new Promise(r => setTimeout(r, 400));
  st = await state();
  check('copiar grupo: cabecera de 3 elementos', /^## Feedback de UI \(3 elementos\)/.test(st.lastCopied), st.lastCopied.slice(0, 80));
  check('copiar grupo: bloque Grupo con nota y 3 selectores',
    /### 1\. Grupo — 3 elementos/.test(st.lastCopied) &&
    /- nota: Los tres precios no se alinean/.test(st.lastCopied) &&
    (st.lastCopied.match(/selector: `.*> div\.precio`/g) || []).length === 3, st.lastCopied);
  await tap(await centerOf('clear'));
  st = await state();
  check('limpiar tras grupo deja 0', st.entries === 0 && st.elements === 0 && st.picking === false, JSON.stringify(st));

  // 11. Sin errores de consola
  check('sin errores JS', errors.length === 0, errors.join(' | '));

  console.log(`\nRESULTADO: ${ok} ok, ${fail} fail`);
  await browser.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('QA crashed:', e); process.exit(2); });
