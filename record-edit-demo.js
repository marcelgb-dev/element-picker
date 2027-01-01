// Records assets/edit-demo.gif for the public (English) element-picker: the "Edit text" flow saved into the HTML.
// Needs puppeteer-core, the headless chromium wrapper and ffmpeg. Runs serve-edit.py on a tmp copy of demo.html.
// Usage:  NODE_PATH=~/.local/share/element-picker-qa/node_modules node record-edit-demo.js
//         ROOT=~/element-picker OUT=/tmp/edit-demo-frames CHROME=~/.local/share/chrome-headless/chrome
const path = require('path');
const fs = require('fs');
const os = require('os');
const net = require('net');
const { spawn, execFileSync } = require('child_process');
const puppeteer = require(process.env.PUPPETEER_PATH || 'puppeteer-core');

const ROOT = process.env.ROOT || __dirname;
const OUT = process.env.OUT || path.join(os.tmpdir(), 'edit-demo-frames');
const CHROME = process.env.CHROME || path.join(process.env.HOME, '.local/share/chrome-headless/chrome');
const FFMPEG = process.env.FFMPEG || path.join(process.env.HOME, '.hermes/tools/ffmpeg-9.0.1-linux-x64/bin/ffmpeg');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
    s.on('error', reject);
  });
}

function endCard(oldText, newText) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  *{box-sizing:border-box}
  html,body{margin:0;height:100%}
  body{background:#faf7f2;color:#1c1917;font:14px/1.45 system-ui,sans-serif;display:flex;flex-direction:column;padding:26px 16px;gap:14px}
  .top{font:600 11px system-ui;color:#78716c;letter-spacing:.08em;text-transform:uppercase}
  h2{margin:14px 0 0;font:800 27px/1.12 system-ui;letter-spacing:-.02em}
  .sub{margin:0;color:#44403c;font:15px Georgia,serif}
  .file{margin-top:10px;font:600 12px ui-monospace,Menlo,monospace;color:#c2410c}
  .diff{background:#fff;border:1px solid #e7e0d5;border-radius:12px;overflow:hidden;font:11.5px/1.55 ui-monospace,Menlo,monospace}
  .diff div{padding:10px 12px;white-space:pre-wrap;word-break:break-word}
  .del{background:#fdece2;color:#9a3412}
  .add{background:#e8f5e9;color:#166534}
  .cap{margin-top:auto;text-align:center;color:#78716c;font:13px system-ui}
  .cap b{color:#c2410c}
</style></head><body>
<div class="top">Saved into the HTML</div>
<h2>Edit text mode</h2>
<p class="sub">Tap a text, rewrite it, press Save.</p>
<div class="file">demo.html</div>
<div class="diff">
  <div class="del">- &lt;h1&gt;${esc(oldText)}&lt;/h1&gt;</div>
  <div class="add">+ &lt;h1&gt;${esc(newText)}&lt;/h1&gt;</div>
</div>
<div class="cap"><b>element-picker</b> · single file · no dependencies · mobile and desktop</div>
</body></html>`;
}

(async () => {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ep-gif-'));
  fs.copyFileSync(path.join(ROOT, 'demo.html'), path.join(tmp, 'demo.html'));

  const PORT = await freePort();
  const base = 'http://127.0.0.1:' + PORT;
  const srv = spawn('python3', [path.join(ROOT, 'serve-edit.py'), tmp, '--port', String(PORT), '--bind', '127.0.0.1'], {
    stdio: ['ignore', 'pipe', 'pipe']
  });
  srv.stderr.on('data', () => {});
  let up = false;
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(base + '/__edit/ping')).ok) { up = true; break; } } catch (e) {}
    await sleep(100);
  }
  if (!up) throw new Error('serve-edit.py did not start');

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  page.on('pageerror', (e) => console.error('pageerror', e.message));

  const frames = [];
  let n = 0;
  const snap = async (ms = 120) => {
    const f = `frame_${String(++n).padStart(4, '0')}.png`;
    await page.screenshot({ path: path.join(OUT, f) });
    frames.push({ f, ms });
  };
  const srBox = (id) => page.evaluate((i) => {
    const r = document.getElementById('element-picker-host').shadowRoot.getElementById(i).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, id);
  const centerOfSel = (sel) => page.evaluate((s) => {
    const el = document.querySelector(s); el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, sel);
  const tap = async (p) => { await page.touchscreen.tap(Math.round(p.x), Math.round(p.y)); await sleep(260); };
  const typeSlow = async (text, per = 2, ms = 90) => {
    for (let i = 0; i < text.length; i += per) {
      await page.keyboard.type(text.slice(i, i + per), { delay: 45 });
      await snap(ms);
    }
  };

  const OLD = 'Point at anything and tell me what\'s off';
  const NEW = 'Point at anything. We\'ll fix what\'s off.';

  await page.goto(base + '/demo.html', { waitUntil: 'load' });
  await page.waitForFunction(() => window.ElementPicker && window.ElementPicker.state().hasEditor);
  await sleep(250); await snap(1200);                                    // page + ✎ Edit text button

  await tap(await srBox('editf')); await sleep(150); await snap(900);    // edit mode banner

  await tap(await centerOfSel('h1')); await sleep(400); await snap(750); // contenteditable + Cancel/Save bar

  await typeSlow(NEW, 2, 90); await sleep(150); await snap(650);          // rewritten headline

  const rp = page.waitForResponse((x) => x.url().endsWith('/__edit') && x.request().method() === 'POST');
  await tap(await srBox('e-save'));
  const resp = await rp;
  if (resp.status() !== 200) throw new Error('save returned ' + resp.status());
  await sleep(250); await snap(1700);                                     // Saved ✓ toast, back to edit mode

  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.ElementPicker && window.ElementPicker.state().hasEditor);
  await sleep(200); await snap(1400);                                     // reload: the new text is still there

  const card = path.join(OUT, 'endcard.html');
  fs.writeFileSync(card, endCard(OLD, NEW));
  await page.goto('file://' + card, { waitUntil: 'load' });
  await sleep(250); await snap(3000);

  const list = frames.map((f) => `file '${f.f}'\nduration ${(f.ms / 1000).toFixed(3)}`).join('\n') +
    `\nfile '${frames[frames.length - 1].f}'\n`;
  fs.writeFileSync(path.join(OUT, 'list.txt'), list);
  console.log('frames:', frames.length, 'total ms:', frames.reduce((a, b) => a + b.ms, 0));

  const gif = path.join(ROOT, 'assets', 'edit-demo.gif');
  execFileSync(FFMPEG, ['-y', '-f', 'concat', '-safe', '0', '-i', path.join(OUT, 'list.txt'),
    '-vf', 'fps=14,scale=390:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=bayer:bayer_scale=4',
    '-loop', '0', gif], { stdio: 'inherit' });
  console.log('gif:', gif, (fs.statSync(gif).size / 1024).toFixed(0) + ' kB');

  await browser.close();
  srv.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
})().catch((e) => { console.error('record crashed:', e); process.exit(1); });
