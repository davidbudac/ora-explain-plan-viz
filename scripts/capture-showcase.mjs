// capture-showcase.mjs
//
// Regenerates the README / landing-page showcase media in site/assets/:
// animated GIF walkthroughs (*.gif) plus the static screenshots (*.png).
//
// Usage:
//   1. Start the dev server:            npm run dev
//   2. Start headless Chrome:
//        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
//          --headless=new --remote-debugging-port=9222 --hide-scrollbars \
//          --user-data-dir="$TMPDIR/chrome-shots-profile" \
//          --window-size=1280,800 about:blank &
//   3. Run:  node scripts/capture-showcase.mjs [appBaseUrl] [cdpPort] [outDir] [only]
//      e.g.  node scripts/capture-showcase.mjs http://localhost:5173 9222 site/assets
//            node scripts/capture-showcase.mjs http://localhost:5173 9222 site/assets sankey
//      A static shot also runs from the single-file build, with no dev server:
//            node scripts/capture-showcase.mjs file://$PWD/dist-single/index.html 9222 site/assets diagnostics
//      Name several shots with commas (hero,start,time). To run two at once, give each its own
//      Chrome (another --remote-debugging-port and --user-data-dir): only the front tab gets clicks.
//
// GIFs are recorded at a 1280x800 viewport (dark theme) with a synthetic
// cursor overlay, then encoded with ffmpeg (palettegen/paletteuse, 1000px
// wide). Static PNGs are captured at deviceScaleFactor 2. Requires Node 22+
// and ffmpeg on PATH.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const BASE = (process.argv[2] || 'http://localhost:5173').replace(/\/$/, '');
// A dev-server base gets a trailing slash; a single-file build (file:///…/dist-single/index.html) takes the query as is.
const APP = /\.html$/.test(BASE) ? BASE : `${BASE}/`;
const CDP_PORT = Number(process.argv[3] || 9222);
const OUT_DIR = process.argv[4] || 'site/assets';
const ONLY = process.argv[5] || null;

let VIEW_W = 1280;
let VIEW_H = 800;
const GIF_WIDTH = 1000;
const GIF_FPS = 12;
/** How much of the Cinema film the GIF records. */
const CINEMA_SECONDS = 15;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- CDP client
class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.message} (${JSON.stringify(msg.error)})`));
        else resolve(msg.result);
      }
    });
  }

  static async connect(port) {
    let page;
    try {
      page = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    } catch {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      page = list.find((t) => t.type === 'page');
    }
    if (!page?.webSocketDebuggerUrl) throw new Error('No debuggable page target found');
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
      ws.addEventListener('open', res, { once: true });
      ws.addEventListener('error', rej, { once: true });
    });
    return new CDP(ws);
  }

  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    this.ws.close();
  }
}

let cdp;

// ------------------------------------------------------------------- helpers
async function evaluate(expression) {
  const res = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (res.exceptionDetails) {
    throw new Error(`Page exception: ${res.exceptionDetails.text} ${res.exceptionDetails.exception?.description ?? ''}`);
  }
  return res.result.value;
}

async function waitFor(expression, { timeout = 15000, interval = 150, label = expression } = {}) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (await evaluate(expression)) return;
    await sleep(interval);
  }
  throw new Error(`Timed out waiting for: ${label}`);
}

async function verify(expression, label) {
  if (!(await evaluate(expression))) throw new Error(`VERIFY FAILED: ${label}`);
  console.log(`  verified: ${label}`);
}

async function setScale(deviceScaleFactor) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: VIEW_W, height: VIEW_H, deviceScaleFactor, mobile: false });
}

/** Change the viewport for the next shots (the tabs bar needs ≥1440px for two plans). */
async function setViewport(w, h) {
  VIEW_W = w; VIEW_H = h;
  await setScale(1);
}

// ------------------------------------------------------------ cursor overlay
// A fake pointer drawn into the page so GIF viewers can follow the clicks.
const CURSOR_SVG =
  `<svg xmlns='http://www.w3.org/2000/svg' width='22' height='30' viewBox='0 0 22 30'>` +
  `<path d='M2 2 L2 24 L8 18 L12 28 L16 26 L12 16.5 L20 16.5 Z' fill='white' stroke='black' stroke-width='1.6' stroke-linejoin='round'/></svg>`;

async function installCursor() {
  await evaluate(`(() => {
    if (document.getElementById('__shot_cursor')) return;
    const c = document.createElement('div');
    c.id = '__shot_cursor';
    Object.assign(c.style, {
      position: 'fixed', left: '0px', top: '0px', width: '22px', height: '30px', zIndex: 2147483647,
      pointerEvents: 'none', backgroundImage: "url(\\"data:image/svg+xml;utf8,${CURSOR_SVG.replace(/"/g, "'").replace(/#/g, '%23')}\\")",
      backgroundRepeat: 'no-repeat', transform: 'translate(-2px,-2px)', opacity: '0',
      filter: 'drop-shadow(0 1px 2px rgba(0,0,0,.6))',
    });
    const r = document.createElement('div');
    r.id = '__shot_ripple';
    Object.assign(r.style, {
      position: 'fixed', left: '0px', top: '0px', width: '28px', height: '28px', borderRadius: '50%',
      border: '3px solid #f59e0b', zIndex: 2147483646, pointerEvents: 'none', opacity: '0',
      transform: 'translate(-50%,-50%)', boxSizing: 'border-box',
    });
    document.body.appendChild(c);
    document.body.appendChild(r);
    window.__cursorPos = { x: 0, y: 0 };
  })()`);
}

async function cursorAt(x, y, { show = true } = {}) {
  await evaluate(`(() => {
    const c = document.getElementById('__shot_cursor'); if (!c) return;
    c.style.left = '${x}px'; c.style.top = '${y}px'; c.style.opacity = '${show ? 1 : 0}';
    window.__cursorPos = { x: ${x}, y: ${y} };
  })()`);
}

async function ripple(x, y) {
  await evaluate(`(() => {
    const r = document.getElementById('__shot_ripple'); if (!r) return;
    r.style.left = '${x}px'; r.style.top = '${y}px';
    r.style.transition = 'none'; r.style.opacity = '0.9'; r.style.width = '10px'; r.style.height = '10px';
    void r.offsetWidth;
    r.style.transition = 'all 420ms ease-out'; r.style.opacity = '0'; r.style.width = '44px'; r.style.height = '44px';
  })()`);
}

/** Smoothly move the fake cursor from its current position to (x, y). */
async function moveCursor(x, y, { duration = 450 } = {}) {
  const from = (await evaluate(`window.__cursorPos || null`)) || { x: VIEW_W / 2, y: VIEW_H / 2 };
  const steps = Math.max(4, Math.round(duration / 40));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const e = t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t; // ease in-out
    await cursorAt(from.x + (x - from.x) * e, from.y + (y - from.y) * e);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x + (x - from.x) * e, y: from.y + (y - from.y) * e });
    await sleep(40);
  }
}

async function rectOf(elExpr) {
  return evaluate(`(() => {
    const el = (${elExpr});
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height, cx: r.x + r.width / 2, cy: r.y + r.height / 2 };
  })()`);
}

/** Trusted click at (x, y), with cursor travel + ripple. */
async function clickAt(x, y, { clickCount = 1, move = true, modifiers = 0, settle = 250 } = {}) {
  if (move) await moveCursor(x, y);
  await ripple(x, y);
  const opts = { x, y, button: 'left', pointerType: 'mouse', modifiers };
  for (let i = 1; i <= clickCount; i++) {
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', clickCount: i, ...opts });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', clickCount: i, ...opts });
    if (clickCount > 1) await sleep(60);
  }
  await sleep(settle);
}

async function clickEl(elExpr, { label = elExpr, ...opts } = {}) {
  const r = await rectOf(elExpr);
  if (!r) throw new Error(`clickEl: element not found: ${label}`);
  await clickAt(r.cx, r.cy, opts);
  return r;
}

const btnByText = (text) =>
  `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(text)} || b.textContent.trim().startsWith(${JSON.stringify(text)}))`;

/**
 * Pick an option in a native <select> by its visible label. Headless Chrome can't
 * render the OS dropdown, so we click the control (cursor + ripple) and then set
 * the value through React's native setter + a change event.
 */
async function chooseOption(selectExpr, label) {
  // Move + ripple only: a real click would open the native popup and stall CDP.
  const r = await rectOf(selectExpr);
  if (!r) throw new Error(`chooseOption: select not found for ${label}`);
  await moveCursor(r.cx, r.cy);
  await ripple(r.cx, r.cy);
  await sleep(250);
  const ok = await evaluate(`(() => {
    const sel = (${selectExpr});
    const opt = [...sel.options].find(o => o.textContent.trim() === ${JSON.stringify(label)});
    if (!opt) return false;
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(sel, opt.value);
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  if (!ok) throw new Error(`chooseOption: no option "${label}"`);
  await sleep(250);
}
const FLOW_SELECT = `document.querySelector('select[title^="Flow metric"]')`;

async function typeText(text, { delay = 28 } = {}) {
  for (const ch of text) {
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', text: ch, key: ch });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ch });
    await sleep(delay);
  }
}

async function pressKey(key, { code, keyCode, modifiers = 0 } = {}) {
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: code ?? key, windowsVirtualKeyCode: keyCode, modifiers });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: code ?? key, windowsVirtualKeyCode: keyCode, modifiers });
}

/** Set a React-controlled textarea's value (native setter + input event). */
async function setTextarea(taExpr, text) {
  const ok = await evaluate(`(() => {
    const ta = (${taExpr});
    if (!ta) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    setter.call(ta, ${JSON.stringify(text)});
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  if (!ok) throw new Error(`setTextarea: textarea not found: ${taExpr}`);
}

/** Merge into the app's persisted settings (localStorage) before a navigation. */
async function setSettings(partial) {
  await evaluate(`(() => {
    const key = 'ora-explain-viz-settings';
    let cur = {}; try { cur = JSON.parse(localStorage.getItem(key) || '{}'); } catch {}
    localStorage.setItem(key, JSON.stringify({ ...cur, ...${JSON.stringify(partial)} }));
  })()`);
}

async function goto(url, { waitNodes = true, settle = 1200, filterPanel = false } = {}) {
  // The "Where to look first" card would cover the plan it talks about.
  await setSettings({ filterPanelCollapsed: !filterPanel, showAnalysisOverview: false });
  await cdp.send('Page.navigate', { url });
  await waitFor(`document.readyState === 'complete' && !!document.querySelector('#root > *')`, { label: 'app mount' });
  if (waitNodes) await waitFor(`document.querySelectorAll('.react-flow__node').length > 0`, { label: 'react-flow nodes' });
  await sleep(settle);
  await installCursor();
}

// ----------------------------------------------------------------- recording
class Recorder {
  /** `clip`: a region in CSS pixels, to record one part of the window. */
  constructor(name, { clip } = {}) {
    this.name = name;
    this.clip = clip ? { x: clip.x, y: clip.y, width: clip.w, height: clip.h, scale: 1 } : undefined;
    this.dir = fs.mkdtempSync(path.join(os.tmpdir(), `shot-${name}-`));
    this.frames = [];
    this.running = false;
  }

  async start() {
    this.running = true;
    this.t0 = Date.now();
    this.loop = (async () => {
      while (this.running) {
        const t = Date.now();
        const res = await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true, clip: this.clip });
        const file = path.join(this.dir, `f${String(this.frames.length).padStart(5, '0')}.png`);
        fs.writeFileSync(file, Buffer.from(res.data, 'base64'));
        this.frames.push({ file, t: t - this.t0 });
        const spent = Date.now() - t;
        await sleep(Math.max(0, 1000 / GIF_FPS - spent));
      }
    })();
  }

  /** Capture a single frame and hold it for `ms` (without live-recording the wait). */
  async hold(ms) {
    await sleep(ms);
  }

  async stop({ tailHold = 1500, video = false, width = GIF_WIDTH, colors = 128, dither = 'bayer:bayer_scale=4', fps = GIF_FPS, gifFrom = 0, gifSeconds } = {}) {
    await sleep(tailHold);
    this.running = false;
    await this.loop;
    // Resample the variable-rate capture to a fixed GIF_FPS sequence (hard links
    // to the latest captured frame at each tick) so wall-clock timing is preserved.
    const seqDir = path.join(this.dir, 'seq');
    fs.mkdirSync(seqDir);
    const total = this.frames[this.frames.length - 1].t;
    let idx = 0;
    let n = 0;
    for (let t = 0; t <= total; t += 1000 / GIF_FPS) {
      while (idx + 1 < this.frames.length && this.frames[idx + 1].t <= t) idx++;
      fs.linkSync(this.frames[idx].file, path.join(seqDir, `${String(n++).padStart(6, '0')}.png`));
    }
    const out = path.join(OUT_DIR, `${this.name}.gif`);
    const input = ['-nostdin', '-y', '-loglevel', 'error', '-framerate', String(GIF_FPS), '-i', path.join(seqDir, '%06d.png')];
    if (video) {
      // The landing page plays this; a GIF of moving gradients is ten times the size.
      const mp4 = path.join(OUT_DIR, `${this.name}.mp4`);
      execFileSync('ffmpeg', [...input, '-vf', 'scale=1200:-2:flags=lanczos', '-c:v', 'libx264', '-crf', '27', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4]);
      console.log(`  saved ${mp4} (${(fs.statSync(mp4).size / 1024 / 1024).toFixed(2)} MB)`);
    }
    const trim = [...(gifFrom ? ['-ss', String(gifFrom)] : []), ...(gifSeconds ? ['-t', String(gifSeconds)] : [])];
    const vf = `fps=${fps},scale=${width}:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=${colors}:stats_mode=diff[p];[s1][p]paletteuse=dither=${dither}:diff_mode=rectangle`;
    execFileSync('ffmpeg', [...input, ...trim, '-vf', vf, '-loop', '0', out]);
    fs.rmSync(this.dir, { recursive: true, force: true });
    const { size } = fs.statSync(out);
    console.log(`  saved ${out} (${(size / 1024 / 1024).toFixed(2)} MB, ${n} frames, ${(total / 1000).toFixed(1)}s)`);
  }
}

/** `clip`: an element expression; the shot is cropped to it. */
async function screenshot(name, { clip, trimRight = 0 } = {}) {
  await cursorAt(-100, -100, { show: false });
  // Park the real pointer over the side panel so no node hover toolbar / tooltip is captured.
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: VIEW_W - 30, y: VIEW_H - 30 });
  await evaluate(`window.getSelection()?.removeAllRanges()`); // drop double-click text selection
  await sleep(500);
  await setScale(2);
  await sleep(400);
  const box = clip && (await rectOf(clip));
  if (clip && !box) throw new Error(`screenshot ${name}: clip element not found`);
  const region = box && { x: box.x, y: box.y, width: box.w - trimRight, height: box.h, scale: 1 };
  const res = await cdp.send('Page.captureScreenshot', { format: 'png', ...(region ? { clip: region } : {}) });
  await setScale(1);
  const file = path.join(OUT_DIR, name);
  fs.writeFileSync(file, Buffer.from(res.data, 'base64'));
  const { size } = fs.statSync(file);
  console.log(`  saved ${file} (${(size / 1024).toFixed(0)} KB)`);
}

// ------------------------------------------------------------------ page ops
const NODE = (id) => `document.querySelector('.react-flow__node[data-id="${id}"]')`;
const VISIBLE_NODE_FILTER = `(n => { const r = n.getBoundingClientRect(); return r.left > 60 && r.top > 200 && r.right < 960 && r.bottom < 780; })`;

async function visibleNodeIds() {
  return evaluate(`[...document.querySelectorAll('.react-flow__node')].filter(${VISIBLE_NODE_FILTER}).map(n => n.getAttribute('data-id'))`);
}

async function detailsByTitle(title) {
  return `[...document.querySelectorAll('details')].find(d => d.querySelector('summary h4')?.textContent.trim() === ${JSON.stringify(title)})`;
}

async function openAccordion(title) {
  const sel = await detailsByTitle(title);
  const r = await rectOf(`${sel}?.querySelector('summary')`);
  if (!r) throw new Error(`accordion not found: ${title}`);
  const isOpen = await evaluate(`${sel}?.open`);
  if (!isOpen) await clickAt(r.cx, r.cy);
  return sel;
}

/** One static screenshot of a deep link, at a viewport small enough to stay legible on the landing page. */
async function still(file, query, { before, clip, trimRight, size = [1120, 700], ...options } = {}) {
  await setViewport(...size);
  await goto(`${APP}${query}`, { waitNodes: false, settle: 1800, ...options });
  await before?.();
  await screenshot(file, { clip, trimRight });
  await setViewport(1280, 800);
}
/** The side panel's collapse handle overlaps the stage's right edge by this much. */
const PANEL_HANDLE = 20;
const CINEMA_STAGE = `document.querySelector('[data-tour="cinema"]')`;
/** Start the Cinema film and skip `beats` beats into it. */
async function startFilm({ beats }) {
  await clickEl(btnByText('Play the execution'), { label: 'Play the execution' });
  for (let i = 0; i < beats; i++) await clickEl(`document.querySelector('button[aria-label="Next beat"]')`, { label: 'Next beat', move: false });
  await cursorAt(-100, -100, { show: false });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: VIEW_W - 30, y: VIEW_H - 30 });
}

// --------------------------------------------------------------------- shots
const SHOTS = {
  // 1. Paste → parse → explore the tree, open a node's details
  async explore() {
    // A previous shot's autosaved session would skip the empty start screen.
    // Leave the app (it re-saves on unload) via a same-origin static file, then clear the key.
    await cdp.send('Page.navigate', { url: `${APP}vite.svg` });
    await sleep(800);
    await evaluate(`localStorage.removeItem('oraplanviz.session.v1')`);
    await goto(`${APP}`, { waitNodes: false, settle: 600 });
    const planText = fs.readFileSync(path.join('src/examples', '22-sql_monitor-Cardinality Trap (NL).txt'), 'utf8');
    const rec = new Recorder('explore');
    await rec.start();
    await sleep(600);
    const ta = await rectOf(`document.querySelector('textarea')`);
    await clickAt(ta.x + 200, ta.y + 60);
    await sleep(200);
    await setTextarea(`document.querySelector('textarea')`, planText);
    await sleep(900);
    await clickEl(btnByText('Parse'), { label: 'Parse button' });
    await sleep(800);
    // The last-used view is remembered across runs; make sure we land on the tree.
    if (!(await evaluate(`!!document.querySelector('.react-flow__node')`))) {
      await clickEl(`document.querySelector('button[role="tab"][title="Tree"]')`, { label: 'Tree tab' });
    }
    await waitFor(`document.querySelectorAll('.react-flow__node').length > 0`, { label: 'tree' });
    await sleep(1800);
    // Click a mid-plan node with predicates.
    const ids = await visibleNodeIds();
    let picked = null;
    for (const id of ids.filter((id) => Number(id) > 1)) {
      await clickEl(NODE(id), { label: `node ${id}` });
      await sleep(350);
      if (await evaluate(`[...document.querySelectorAll('details summary h4')].some(h => h.textContent.includes('Predicates'))`)) { picked = id; break; }
    }
    if (!picked) throw new Error('explore: no node with predicates');
    await sleep(1500);
    // Arrow-key navigation: parent, then sibling.
    await pressKey('ArrowUp', { keyCode: 38 });
    await sleep(1000);
    await pressKey('ArrowRight', { keyCode: 39 });
    await sleep(1000);
    await rec.stop();
    await screenshot('tree.png');
  },

  // 2. Hotspots + cardinality mismatch drill-down
  async hotspots() {
    await goto(`${APP}?example=23&view=hierarchical`);
    await verify(`[...document.querySelectorAll('span,h4')].some(el => el.textContent.trim() === 'Hotspots')`, 'Hotspots panel visible');
    const rec = new Recorder('hotspots');
    await rec.start();
    await sleep(900);
    // Hover the hotspot node first.
    const hot = await rectOf(`[...document.querySelectorAll('.react-flow__node')].find(n => /Hotspot/i.test(n.textContent))`);
    if (hot) { await moveCursor(hot.cx, hot.cy, { duration: 700 }); await sleep(900); }
    // Findings are grouped by rule: open the first group (if grouped), then expand its first finding.
    if (!(await rectOf(`document.querySelector('button[title="Expand"]')`))) {
      await clickEl(`[...document.querySelectorAll('button[aria-expanded="false"]')].find(b => /mismatch/i.test(b.textContent))`, { label: 'first finding group' });
      await sleep(900);
    }
    const FINDING = `document.querySelector('button[title="Expand"]')`;
    await clickEl(FINDING, { label: 'expand first finding' });
    await sleep(1800);
    await clickEl(`document.querySelector('button[title="Collapse"]')?.parentElement?.querySelector('button.flex-1')`, { label: 'first finding title' });
    await sleep(2000);
    await verify(`[...document.querySelectorAll('span,h4,div')].some(el => /Cardinality mismatch/i.test(el.textContent) && el.children.length === 0)`, 'cardinality mismatch shown in detail panel');
    // Back to the overview, then jump to the slowest operation.
    await pressKey('Escape', { keyCode: 27 });
    await sleep(900);
    const slowest = await detailsByTitle('Slowest ops');
    await clickEl(`${slowest}?.querySelector('div button')`, { label: 'first slowest op' });
    await sleep(1800);
    await rec.stop();
  },

  // 3. Compare two plans (before / after)
  async compare() {
    await setViewport(1680, 900);
    await goto(`${APP}?example=27&view=hierarchical`);
    const rec = new Recorder('compare');
    await rec.start();
    await sleep(900);
    await clickEl(`document.querySelector('button[aria-label="Add plan"]')`, { label: 'add plan' });
    await sleep(600);
    // Plan B's empty state offers example cards; pick the partition-range one.
    await clickEl(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('Partition Range Ite'))`, { label: 'example 28 card' });
    await waitFor(`[...document.querySelectorAll('button[title*="double-click to rename"]')].filter(t => !t.title.includes('(empty)')).length >= 2`, { label: 'two plan tabs' });
    await sleep(1500);
    // Command palette (Cmd+K) → "Split compare (dual trees)".
    await pressKey('k', { code: 'KeyK', keyCode: 75, modifiers: 4 });
    await sleep(700);
    await typeText('split compare', { delay: 60 });
    await sleep(900);
    await pressKey('Enter', { keyCode: 13 });
    await sleep(1200);
    await pressKey('Escape', { keyCode: 27 }); // palette stays open after toggles
    await sleep(2200);
    await verify(`document.querySelectorAll('.react-flow').length >= 2`, 'two tree panes');
    const COMPARE_TAB = `document.querySelector('button[role="tab"][title="Compare"]')`;
    if (!((await rectOf(COMPARE_TAB))?.w > 0)) {
      // Ribbon squeezed: the Compare tab lives in the "More views" overflow menu.
      await clickEl(`document.querySelector('button[title="More views"]')`, { label: 'More views' });
      await sleep(500);
      await clickEl(`document.querySelector('[role="menuitemradio"][title="Compare"]')`, { label: 'Compare menu item' });
    } else {
      await clickEl(COMPARE_TAB, { label: 'Compare tab' });
    }
    await sleep(2500);
    await verify(`[...document.querySelectorAll('button')].some(b => b.title === 'Compare' && b.getAttribute('aria-selected') === 'true')`, 'Compare tab active');
    await rec.stop();
    await setViewport(1280, 800);
  },

  // 5. Sankey with metric toggle
  async sankey() {
    await goto(`${APP}?example=21&view=sankey`, { waitNodes: false });
    await waitFor(`document.querySelectorAll('svg path').length > 5`, { label: 'sankey paths' });
    await sleep(1000);
    const rec = new Recorder('sankey');
    await rec.start();
    await sleep(900);
    await chooseOption(FLOW_SELECT, 'A-Time');
    await sleep(1800);
    await chooseOption(FLOW_SELECT, 'Total rows');
    await sleep(1800);
    await chooseOption(FLOW_SELECT, 'Cost');
    await sleep(1500);
    // Hover a flow link for the tooltip.
    const link = await evaluate(`(() => { const p = [...document.querySelectorAll('svg path')].map(p => p.getBoundingClientRect()).filter(r => r.width > 40 && r.height > 20).sort((a,b) => b.height - a.height)[0]; return p ? { cx: p.x + p.width / 2, cy: p.y + p.height / 2 } : null; })()`);
    if (link) { await moveCursor(link.cx, link.cy); await sleep(1400); }
    await rec.stop();
  },

  // 6. Annotate (note + highlight) and share via URL
  async annotate() {
    await setViewport(1360, 840);
    await goto(`${APP}?example=22&view=hierarchical`);
    const rec = new Recorder('annotate');
    await rec.start();
    await sleep(800);
    // Everything from the toolbar above the box, so the viewer's eye stays in one place.
    await clickEl(NODE(4), { label: 'the full scan' });
    await sleep(700);
    await clickEl(`document.querySelector('button[title^="Paint with"]')`, { label: 'highlight' });
    await sleep(900);
    await clickEl(`document.querySelector('button[title="Add note"]')`, { label: 'add note' });
    await sleep(400);
    await typeText('Country, currency and language go together: try a column group');
    await sleep(900);
    await clickEl(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save')`, { label: 'save note' });
    await sleep(1400);
    await verify(`${NODE(4)}.textContent.includes('column group') || !!document.querySelector('button[title="Edit note"]')`, 'note saved');
    // The note made the card taller: bring all of it back into view.
    await clickEl(`document.querySelector('.react-flow__controls-fitview')`, { label: 'fit view' });
    await sleep(1200);
    // Share via URL.
    await clickEl(`document.querySelector('button[title="Share plan via URL"]')`, { label: 'share button' });
    await sleep(2200);
    await rec.stop();
    // Not while recording: a screenshot changes the frame size, which cuts the GIF short.
    await sleep(5000); // the "Link copied" toast
    await screenshot('annotations.png');
    await setViewport(1280, 800);
  },

  // 7. Cinema: the execution as a film, from just before the rows outrun the estimate.
  async cinema() {
    await setViewport(1440, 860);
    await goto(`${APP}?example=22&view=cinema`, { waitNodes: false, settle: 1500 });
    await startFilm({ beats: 5 });
    const stage = await rectOf(CINEMA_STAGE);
    const rec = new Recorder('cinema', { clip: { ...stage, w: stage.w - PANEL_HANDLE } });
    await rec.start();
    await sleep(CINEMA_SECONDS * 1000);
    await rec.stop({ tailHold: 0, video: true, width: 760, colors: 64, dither: 'none', fps: 8, gifFrom: 5, gifSeconds: 7 });
    await setViewport(1280, 800);
  },

  // 8. Static screenshots, one per question on the landing page and in the docs.
  async hero() {
    await still('hero.png', '?example=22&view=hierarchical&node=4', { size: [1360, 800] });
    await verify(`document.documentElement.classList.contains('dark')`, 'dark theme active');
  },
  async start() {
    // An autosaved session or recent plans would replace the empty start screen.
    await cdp.send('Page.navigate', { url: `${APP}vite.svg` });
    await sleep(800);
    await evaluate(`['oraplanviz.session.v1', 'oraplanviz.recent.v1'].forEach((key) => localStorage.removeItem(key))`);
    await still('start.png', '', { size: [1280, 1088] });
  },
  estimates: () => still('cardinality.png', '?example=22&view=hierarchical&node=4', { size: [1280, 760] }),
  time: () => still('hotspot.png', '?example=23&view=hierarchical'),
  sankeyStill: () => still('sankey.png', '?example=21&view=sankey', { before: () => chooseOption(FLOW_SELECT, 'Total rows') }),
  cinemaStill: () => still('cinema.png', '?example=22&view=cinema', {
    size: [1440, 860],
    clip: CINEMA_STAGE,
    trimRight: PANEL_HANDLE,
    before: async () => {
      await startFilm({ beats: 6 });
      await waitFor(`${CINEMA_STAGE}.textContent.includes('passes its estimate')`, { label: 'the misestimate beat' });
      await sleep(2200);
      await clickEl(`document.querySelector('button[aria-label="Pause"]')`, { label: 'Pause' });
    },
  }),
  hints: () => still('hints.png', '?example=29&view=sql', {
    before: async () => {
      await clickEl(btnByText('Hints lens'), { label: 'Hints lens' });
      await clickEl(`[...document.querySelectorAll('button,summary')].find(b => b.textContent.includes('Plan decisions'))`, { label: 'Plan decisions' });
    },
  }),
  metadata: () => still('metadata.png', '?example=22&view=metadata', {
    before: () => clickEl(btnByText('PLANVIZ.ORDERS'), { label: 'ORDERS table' }),
  }),
  compareStill: () => still('compare.png', '?example=31', { size: [1440, 640] }),
  timeline: () => still('timeline.png', '?example=23&view=timeline', { size: [1360, 560] }),
  diagnostics: () => still('diagnostics.png', '?example=30&view=diagnostics', { size: [1240, 640] }),
};

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  cdp = await CDP.connect(CDP_PORT);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  // Unsaved notes make the app ask before leaving the page, and navigation waits for the answer.
  cdp.ws.addEventListener('message', (ev) => {
    if (JSON.parse(ev.data).method === 'Page.javascriptDialogOpening') {
      cdp.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
    }
  });
  // Only the front tab receives clicks: one run per Chrome instance.
  await cdp.send('Page.bringToFront');
  await setScale(1);

  // Initial navigation (plain): gives us a same-origin page so localStorage is reachable.
  await cdp.send('Page.navigate', { url: `${APP}` });
  await waitFor(`document.readyState === 'complete' && !!document.querySelector('#root > *')`, { label: 'app mount' });
  await evaluate(`localStorage.setItem('theme', 'dark')`);
  // The app's default look, whatever this Chrome profile was left with.
  await setSettings({ palette: 'graphite', sankeyMetric: 'rows', nodeIndicatorMetric: undefined, hintLens: false, focusMode: false, hotspotsEnabled: true });

  const names = ONLY ? ONLY.split(',') : Object.keys(SHOTS);
  for (const name of names) {
    if (!SHOTS[name]) throw new Error(`unknown shot: ${name}`);
    console.log(`shot: ${name}`);
    await SHOTS[name]();
  }
  await cdp.send('Page.close');
  cdp.close();
  console.log('done.');
}

main().catch(async (err) => {
  console.error(err);
  // What the page looked like when the step failed; then close it, or it stays in front of the next run.
  const file = path.join(os.tmpdir(), 'capture-failure.png');
  const saved = cdp?.send('Page.captureScreenshot', { format: 'png' }).then(({ data }) => {
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    console.error(`page at that moment: ${file}`);
    return cdp.send('Page.close');
  });
  await Promise.race([saved?.catch(() => {}), sleep(5000)]);
  process.exit(1);
});
