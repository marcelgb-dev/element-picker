// Graba assets/demo.gif de la version PUBLICA (inglesa) de element-picker sin entorno grafico.
// Requiere puppeteer-core (NODE_PATH a node_modules) y el wrapper de chromium headless.
// Uso:  NODE_PATH=~/.local/share/element-picker-qa/node_modules node record-demo.js
//       ROOT=~/element-picker OUT=/tmp/picker-frames CHROME=~/.local/share/chrome-headless/chrome
// Despues:  cd $OUT && ffmpeg -y -f concat -safe 0 -i list.txt -vf "fps=14,scale=390:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=bayer:bayer_scale=4" -loop 0 $ROOT/assets/demo.gif
// El demo es ingles desde v1.2.0: ids del shadow DOM 'fab','note','keep','copy'; clases 'article.card'.
const path = require('path');
const fs = require('fs');
const http = require('http');
const puppeteer = require('puppeteer-core');

const ROOT = process.env.ROOT || path.join(process.env.HOME, 'element-picker');
const OUT = process.env.OUT || '/tmp/picker-gif-frames';
const CHROME = process.env.CHROME || path.join(process.env.HOME, '.local/share/chrome-headless/chrome');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function serve() {
  return new Promise(resolve => {
    const srv = http.createServer((req, res) => {
      const rel = decodeURIComponent(req.url.split('?')[0]);
      const p = path.join(ROOT, rel === '/' ? 'demo.html' : rel);
      if (!p.startsWith(ROOT) || !fs.existsSync(p)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' });
      fs.createReadStream(p).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

(async () => {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await serve();
  const port = srv.address().port;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  page.on('pageerror', e => console.error('pageerror', e.message));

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
  const cornerOfSel = (sel) => page.evaluate((s) => {
    const el = document.querySelector(s); el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect(); return { x: r.left + 6, y: r.top + 6 };
  }, sel);
  const centerOfSel = (sel) => page.evaluate((s) => {
    const el = document.querySelector(s); el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, sel);
  const tap = async (p) => { await page.touchscreen.tap(Math.round(p.x), Math.round(p.y)); await sleep(260); };
  const typeSlow = async (text, per = 2, ms = 110) => {
    for (let i = 0; i < text.length; i += per) {
      await page.keyboard.type(text.slice(i, i + per), { delay: 50 });
      await snap(ms);
    }
  };

  await page.goto(`http://127.0.0.1:${port}/demo.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.ElementPicker && window.ElementPicker.version);
  await sleep(300); await snap(1300);
  await tap(await srBox('fab')); await sleep(150); await snap(750);                          // pick mode
  await tap(await centerOfSel('h1')); await sleep(450); await snap(450); await snap(550);    // h1 sheet
  await tap(await srBox('note')); await sleep(250);
  await typeSlow('Headline is too big on mobile'); await snap(800);
  await tap(await srBox('keep')); await sleep(350); await snap(600);                         // keep picking
  await tap(await cornerOfSel('article.card')); await sleep(450); await snap(600);          // card (corner/padding)
  await tap(await srBox('note')); await sleep(200);
  await typeSlow('Too much space on top', 2, 100); await snap(700);
  await tap(await srBox('copy')); await sleep(300); await snap(1600);                       // copy + toast

  const md = await page.evaluate(() => window.ElementPicker.state().lastCopied);
  fs.writeFileSync(path.join(OUT, 'output.md'), md);
  const end = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>*{box-sizing:border-box}html,body{margin:0;height:100%}body{background:#faf7f2;color:#1c1917;font:14px/1.4 system-ui,sans-serif;display:flex;flex-direction:column;padding:20px 14px;gap:10px}.top{font:600 12px system-ui;color:#78716c;letter-spacing:.06em;text-transform:uppercase;padding:0 4px}.bubble{align-self:flex-end;background:#1c1917;color:#faf7f2;border-radius:16px 16px 4px 16px;padding:12px 14px;font:11.5px/1.5 ui-monospace,Menlo,monospace;white-space:pre-wrap;max-width:100%;overflow:hidden}.cap{margin-top:auto;text-align:center;color:#78716c;font:13px system-ui}.cap b{color:#c2410c}</style></head><body>
<div class="top">Pasted in the agent chat</div><div class="bubble">${md.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</div>
<div class="cap"><b>element-picker</b> · single file · no dependencies · mobile and desktop</div></body></html>`;
  const endPath = path.join(OUT, 'endcard.html');
  fs.writeFileSync(endPath, end);
  await page.goto('file://' + endPath, { waitUntil: 'load' }); await sleep(250); await snap(3000);

  const list = frames.map(f => `file '${f.f}'\nduration ${(f.ms / 1000).toFixed(3)}`).join('\n') + `\nfile '${frames[frames.length - 1].f}'\n`;
  fs.writeFileSync(path.join(OUT, 'list.txt'), list);
  console.log('frames:', frames.length, 'total ms:', frames.reduce((a, b) => a + b.ms, 0));
  await browser.close(); srv.close();
})().catch(e => { console.error('record crashed:', e); process.exit(1); });
