// Real-browser QA (headless Chromium, mobile viewport) for the "Edit text" mode of element-picker + serve-edit.py.
// Usage:  node qa-edit.js
//       CHROME=~/.local/share/chrome-headless/chrome (default)
//       PUPPETEER_PATH=.../puppeteer-core (default ~/.local/share/element-picker-qa/node_modules/puppeteer-core)
// Starts serve-edit.py over a tmp folder, edits texts from the page and checks the HTML on disk.
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');
const puppeteer = require(process.env.PUPPETEER_PATH ||
  path.join(os.homedir(), '.local/share/element-picker-qa/node_modules/puppeteer-core'));
const CHROME = process.env.CHROME || path.join(os.homedir(), '.local/share/chrome-headless/chrome');
const SERVER = path.join(__dirname, 'serve-edit.py');

const PAGE_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Edit text QA</title>
<style>
  body{font-family:system-ui,sans-serif;margin:16px;font-size:17px}
  h1{font-size:26px;margin:0 0 8px}
  p{margin:10px 0}
  #multi{padding:12px;border:1px solid #ddd}
  #cta{padding:10px 16px}
</style>
</head>
<body>
<h1>Ceramic studio</h1>
<p class="intro">Weekly classes in the neighbourhood.</p>
<button id="cta">Book a spot</button>
<p id="amp">Bread &amp; coffee</p>
<p class="price">4,99 €</p>
<p class="price">4,99 €</p>
<p class="price">9,99 €</p>
<p id="multi">Text with <b>bold</b> inside.</p>
</body>
</html>`;

const SUB_HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Sub</title></head>
<body><h2>Another page</h2><p>Secondary content.</p></body></html>`;

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
    s.on('error', reject);
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const PORT = await freePort();
  const base = 'http://127.0.0.1:' + PORT;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ep-edit-'));
  const FILE = path.join(tmp, 'index.html');
  fs.writeFileSync(FILE, PAGE_HTML);
  fs.mkdirSync(path.join(tmp, 'sub'));
  const SUB = path.join(tmp, 'sub', 'otra.html');
  fs.writeFileSync(SUB, SUB_HTML);
  fs.writeFileSync(path.join(tmp, 'notes.txt'), 'do not touch\n');
  fs.writeFileSync(path.join(tmp, '..', 'ep-outside.html'), '<p>outside</p>\n');

  const srv = spawn('python3', [SERVER, tmp, '--port', String(PORT), '--bind', '127.0.0.1'], {
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let srvErr = '';
  srv.stderr.on('data', (d) => { srvErr += d.toString(); });
  srv.stdout.on('data', () => {});

  let browser;
  let pass = 0;
  const fails = [];
  function check(name, cond, extra) {
    if (cond) { pass++; console.log('ok   ' + name); }
    else { fails.push(name); console.log('FAIL ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : '')); }
  }
  const read = () => fs.readFileSync(FILE, 'utf8');

  try {
    let up = false;
    for (let i = 0; i < 60; i++) {
      try { const r = await fetch(base + '/__edit/ping'); if (r.ok) { up = true; break; } } catch (e) {}
      await sleep(100);
    }
    if (!up) throw new Error('serve-edit.py did not start: ' + srvErr);

    // --- direct API (no browser) ---
    const page0 = await (await fetch(base + '/')).text();
    const tm = /element-picker\.js\?token=([^"&]+)/.exec(page0);
    const token = tm ? tm[1] : '';
    check('served HTML injects the picker with token', !!token);
    check('injected only once', (page0.match(/__element-picker\.js/g) || []).length === 1);
    check('HTML on disk does not carry the injection', !read().includes('__element-picker'));
    const js = await fetch(base + '/__element-picker.js');
    check('serves element-picker.js', js.ok && (await js.text()).includes('saveTextEdit'));

    const postRaw = (body, hdrs) => fetch(base + '/__edit', {
      method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, hdrs || {}),
      body: typeof body === 'string' ? body : JSON.stringify(body)
    });
    let r = await postRaw({ file: 'index.html', old: 'x', new: 'y' }, {});
    check('POST without token -> 403', r.status === 403);
    r = await postRaw({ file: 'index.html', old: 'x', new: 'y' }, { 'X-Edit-Token': 'wrong' });
    check('POST wrong token -> 403', r.status === 403);
    const auth = { 'X-Edit-Token': token };
    r = await postRaw({ file: '../ep-outside.html', old: 'outside', new: 'inside' }, auth);
    check('POST outside the root -> 403', r.status === 403, r.status);
    r = await postRaw({ file: 'notes.txt', old: 'do not touch', new: 'touched' }, auth);
    check('POST .txt -> 403', r.status === 403, r.status);
    r = await postRaw({ file: 'missing.html', old: 'x', new: 'y' }, auth);
    check('POST missing file -> 404', r.status === 404, r.status);
    r = await postRaw({ file: 'index.html', old: 'not in the source', new: 'y' }, auth);
    check('POST text not found -> 404', r.status === 404, r.status);
    r = await postRaw({ file: 'index.html', old: '   ', new: 'y' }, auth);
    check('POST empty old -> 400', r.status === 400, r.status);
    r = await postRaw('{not json', auth);
    check('POST broken JSON -> 400', r.status === 400, r.status);
    r = await postRaw({ file: 'index.html', old: '4,99 €', new: '5,00 €' }, auth);
    check('POST repeated text -> 409', r.status === 409, r.status);
    check('409 returns count', r.ok ? false : (await r.json()).count === 2);
    r = await postRaw({ file: 'sub/otra.html', old: 'Another page', new: 'Page two' }, auth);
    check('POST in a subfolder -> 200 and writes that file', r.status === 200 && fs.readFileSync(SUB, 'utf8').includes('<h2>Page two</h2>'));
    fs.writeFileSync(SUB, SUB_HTML); // reset for the browser test

    // --- browser ---
    browser = await puppeteer.launch({
      executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-gpu']
    });
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const errors = [];
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('console', (m) => {
      // 409 from the repeated-text test shows up as a failed resource in the console; expected.
      if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text());
    });

    const shadowEval = (id, fn) => page.evaluate((id, fnSrc) => {
      const el = document.getElementById('element-picker-host').shadowRoot.getElementById(id);
      // eslint-disable-next-line no-new-func
      return new Function('el', 'return (' + fnSrc + ')(el)')(el);
    }, id, fn.toString());
    const clickShadow = (id) => shadowEval(id, (el) => el.click());
    const tapShadow = async (id) => {
      const c = await page.evaluate((id) => {
        const r = document.getElementById('element-picker-host').shadowRoot.getElementById(id).getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }, id);
      await page.touchscreen.tap(c.x, c.y);
    };
    const shadowText = (id) => shadowEval(id, (el) => el.textContent);
    const isVisible = (id) => shadowEval(id, (el) => !el.hasAttribute('hidden') && getComputedStyle(el).display !== 'none');
    const state = () => page.evaluate(() => window.ElementPicker.state());
    const tap = async (sel, dx, dy) => {
      const r = await page.evaluate((s) => {
        const el = document.querySelector(s);
        const b = el.getBoundingClientRect();
        return { x: b.left, y: b.top, w: b.width, h: b.height };
      }, sel);
      await page.touchscreen.tap(r.x + (dx !== undefined ? dx : r.w / 2), r.y + (dy !== undefined ? dy : r.h / 2));
    };
    const typeInto = async (sel, text) => {
      await page.evaluate((s) => {
        const el = document.querySelector(s);
        el.focus();
        const range = document.createRange();
        range.selectNodeContents(el);
        const g = window.getSelection();
        g.removeAllRanges();
        g.addRange(range);
      }, sel);
      await page.keyboard.type(text);
    };
    const saveAndWait = async () => {
      const rp = page.waitForResponse((x) => x.url().endsWith('/__edit') && x.request().method() === 'POST');
      await tapShadow('e-save');   // real tap: if the bar lacks pointer-events:auto the tap never lands
      return rp;
    };

    await page.goto(base + '/', { waitUntil: 'load' });
    await page.waitForFunction(() => window.ElementPicker && window.ElementPicker.version === '1.3.0');
    await page.waitForFunction(() => window.ElementPicker.state().hasEditor);
    check('"Edit text" button visible with the server', await isVisible('editf'));

    // enter edit mode
    await clickShadow('editf');
    await page.waitForFunction(() => window.ElementPicker.state().editing);
    check('edit-mode banner', (await shadowText('banner')).includes('Tap a text'));

    // edit h1
    await tap('h1');
    await page.waitForFunction(() => window.ElementPicker.state().editingText !== null);
    check('h1 becomes editable on tap', await page.evaluate(() => document.querySelector('h1').getAttribute('contenteditable') !== null));
    check('Save/Cancel bar visible', await isVisible('editbar'));
    await typeInto('h1', 'Pottery studio');
    let resp = await saveAndWait();
    check('save h1 -> 200', resp.status() === 200, resp.status());
    await page.waitForFunction(() => window.ElementPicker.state().editingText === null);
    check('h1 in the file', read().includes('<h1>Pottery studio</h1>'));
    check('h1 not contenteditable after save', await page.evaluate(() => !document.querySelector('h1').hasAttribute('contenteditable')));
    check('still in edit mode after save', (await state()).editing === true);
    check('bar hidden after save', !(await isVisible('editbar')));

    // persistence across reload
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.ElementPicker && window.ElementPicker.state().hasEditor);
    check('reload shows the new text', await page.evaluate(() => document.querySelector('h1').textContent === 'Pottery studio'));
    check('after reload the Edit text button is visible', await isVisible('editf'));
    await clickShadow('editf');
    await page.waitForFunction(() => window.ElementPicker.state().editing);

    // HTML entity in the source
    await tap('#amp');
    await page.waitForFunction(() => window.ElementPicker.state().editingText === 'Bread & coffee');
    await typeInto('#amp', 'Bread and coffee');
    resp = await saveAndWait();
    check('save with &amp; -> 200', resp.status() === 200, resp.status());
    await page.waitForFunction(() => window.ElementPicker.state().editingText === null);
    check('file: entity replaced', read().includes('<p id="amp">Bread and coffee</p>'));

    // repeated text -> 409, file untouched, cancel restores
    const before = read();
    await tap('.price');
    await page.waitForFunction(() => window.ElementPicker.state().editingText === '4,99 €');
    await typeInto('.price', '5,50 €');
    resp = await saveAndWait();
    check('saving repeated text -> 409', resp.status() === 409, resp.status());
    await page.waitForFunction(() => document.getElementById('element-picker-host').shadowRoot
      .getElementById('toast').textContent.includes('2 times'));
    check('file untouched after 409', read() === before);
    await tapShadow('e-cancel');
    await page.waitForFunction(() => window.ElementPicker.state().editingText === null);
    check('cancel restores the DOM', await page.evaluate(() => document.querySelector('.price').textContent === '4,99 €'));
    check('cancel writes nothing', read() === before);

    // Escape cancels an edit; Escape without an open text leaves the mode
    await tap('#cta');
    await page.waitForFunction(() => window.ElementPicker.state().editingText === 'Book a spot');
    await typeInto('#cta', 'Something else');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.ElementPicker.state().editingText === null);
    check('Escape cancels the edit', await page.evaluate(() => document.querySelector('#cta').textContent === 'Book a spot'));
    check('Escape stays in edit mode while editing', (await state()).editing === true);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.ElementPicker.state().editing === false);
    check('Escape without an edit leaves the mode', (await state()).editing === false);

    // container with child elements -> warning, no edit
    await clickShadow('editf');
    await page.waitForFunction(() => window.ElementPicker.state().editing);
    await tap('#multi', 4, 4);
    await page.waitForFunction(() => document.getElementById('element-picker-host').shadowRoot
      .getElementById('toast').textContent.includes('several text pieces'));
    check('container with children is not editable', (await state()).editingText === null);
    await sleep(50);

    // HTML escaping on save
    await tap('#cta');
    await page.waitForFunction(() => window.ElementPicker.state().editingText === 'Book a spot');
    await typeInto('#cta', '<b>x</b> & more');
    resp = await saveAndWait();
    check('save text with < and & -> 200', resp.status() === 200, resp.status());
    await page.waitForFunction(() => window.ElementPicker.state().editingText === null);
    check('file: < and & escaped', read().includes('id="cta">&lt;b&gt;x&lt;/b&gt;') &&
      read().includes('&amp;') && !read().includes('<b>x</b>'));
    check('DOM: literal text shown', await page.evaluate(() =>
      document.querySelector('#cta').textContent.indexOf('<b>x</b>') === 0));

    // leave edit mode and check the picker still works
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.ElementPicker.state().editing === false);
    await clickShadow('fab');
    await page.waitForFunction(() => window.ElementPicker.state().picking);
    await tap('h1');
    await page.waitForFunction(() => window.ElementPicker.state().entries === 1 && window.ElementPicker.state().sheetOpen);
    check('regression: picker marks elements', (await state()).markdown.includes('<h1>'));
    await clickShadow('copy');
    await page.waitForFunction(() => window.ElementPicker.state().entries >= 0);
    await sleep(100);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    // subfolder from the browser edits its own file
    await page.goto(base + '/sub/otra.html', { waitUntil: 'load' });
    await page.waitForFunction(() => window.ElementPicker && window.ElementPicker.state().hasEditor);
    await clickShadow('editf');
    await page.waitForFunction(() => window.ElementPicker.state().editing);
    await tap('h2');
    await page.waitForFunction(() => window.ElementPicker.state().editingText === 'Another page');
    await typeInto('h2', 'Page two');
    resp = await saveAndWait();
    check('edit subfolder -> 200', resp.status() === 200, resp.status());
    check('subfolder writes sub/otra.html', fs.readFileSync(SUB, 'utf8').includes('<h2>Page two</h2>'));
    check('index.html untouched from sub', read().includes('<h1>Pottery studio</h1>'));

    check('no JS errors', errors.length === 0, errors);

    console.log('\n' + tmp);
    console.log(pass + ' ok, ' + fails.length + ' fail' + (fails.length ? ': ' + fails.join(' | ') : ''));
    if (fails.length) process.exitCode = 1;
  } catch (e) {
    console.error('ERROR: ' + (e && e.stack || e));
    console.error('serve-edit stderr:\n' + srvErr);
    process.exitCode = 1;
  } finally {
    try { if (browser) await browser.close(); } catch (e) {}
    srv.kill();
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
    try { fs.rmSync(path.join(tmp, '..', 'ep-outside.html'), { force: true }); } catch (e) {}
  }
})();
