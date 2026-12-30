import { chromium } from 'playwright-core';
import { build, preview } from 'vite';
import { writeFile } from 'node:fs/promises';

// ROOT=<dir> builds another checkout with this same harness. Output lands in that checkout.
if (process.env.ROOT) process.chdir(process.env.ROOT);
const cap = Number(process.env.RAF_CAP) || 0;
const runs = Number(process.env.RUNS) || 1;

// Instrument a separate, minified production build. The normal public build has no probe.
const outDir = 'node_modules/.tmp/profile';
const config = { build: { outDir, emptyOutDir: true }, logLevel: 'error' };
let probed = false;
await build({
  ...config,
  plugins: [{
    name: 'profile-world', enforce: 'pre',
    transform(code, id) {
      if (!id.endsWith('/WorldCanvas.tsx')) return;
      probed = code.includes('import.meta.env.DEV && <DevProbe />');
      return code.replace('import.meta.env.DEV && <DevProbe />', '<DevProbe />');
    },
  }],
});
if (!probed) throw new Error('DevProbe line not found in WorldCanvas.tsx');

// name, width, height, DPR, CPU slowdown, cores, deviceMemory, spoofed GPU, user agent
const profiles = [
  ['desktop', 1920, 1080, 1, 1, 16, 8],
  ['laptop', 1366, 768, 1.25, 4, 8, 8, 'ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11 vs_5_0 ps_5_0, D3D11)'],
  ['phone', 390, 844, 3, 4, 8, 4, 'Adreno (TM) 730'],
  ['budget', 360, 800, 2, 8, 4, 2, 'Adreno (TM) 610'],
  ['iphone', 390, 844, 3, 4, 4, undefined, 'Apple GPU',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1'],
];

// Runs in the page before the app. Counts raw GL draws and times every rAF callback that draws.
function instrument({ cores, memory, gpu, cap }) {
  Object.defineProperty(navigator, 'hardwareConcurrency', { value: cores });
  Object.defineProperty(navigator, 'deviceMemory', { value: memory });
  const perf = window.__perf = { rows: null, onFrame: null, pending: [] };
  const gl2 = WebGL2RenderingContext.prototype;
  const { getParameter, getExtension } = gl2;
  perf.getParameter = getParameter;
  if (gpu) gl2.getParameter = function (p) { return p === 0x9246 ? gpu : getParameter.call(this, p); };

  const TIME_ELAPSED = 0x88bf, DISJOINT = 0x8fbb;
  const pool = [];
  let frame = null;
  const begin = gl => {
    if (!frame || frame.gl) return;
    frame.gl = gl;
    if (!getExtension.call(gl, 'EXT_disjoint_timer_query_webgl2')) return;
    frame.query = pool.pop() || gl.createQuery();
    gl.beginQuery(TIME_ELAPSED, frame.query);
  };
  perf.poll = () => {
    let disjoint;
    while (perf.pending.length) {
      const { gl, query, row } = perf.pending[0];
      if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) break;
      disjoint ??= getParameter.call(gl, DISJOINT);
      if (!disjoint) row.gpu = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
      pool.push(query);
      perf.pending.shift();
    }
  };
  const add = (gl, mode, count, instances = 1) => {
    begin(gl);
    if (!frame) return;
    frame.triangles += (mode === 4 ? count / 3 : mode === 5 || mode === 6 ? Math.max(0, count - 2) : 0) * instances;
  };
  const wrap = (target, name, before) => {
    const original = target[name];
    target[name] = function (...args) {
      before.call(this, ...args);
      return original.apply(this, args);
    };
  };
  const draw = (gl, ...rest) => { add(gl, ...rest); if (frame) frame.calls++; };
  wrap(gl2, 'drawArrays', function (mode, _, count) { draw(this, mode, count); });
  wrap(gl2, 'drawElements', function (mode, count) { draw(this, mode, count); });
  wrap(gl2, 'drawRangeElements', function (mode, _, __, count) { draw(this, mode, count); });
  wrap(gl2, 'drawArraysInstanced', function (mode, _, count, n) { draw(this, mode, count, n); });
  wrap(gl2, 'drawElementsInstanced', function (mode, count, _, __, n) { draw(this, mode, count, n); });
  for (const name of ['clear', 'clearBufferfv', 'clearBufferfi', 'blitFramebuffer']) wrap(gl2, name, function () { begin(this); });
  // A multi-draw is one call with summed triangles. Argument positions: counts, offset, instances, offset, total.
  const multi = {
    multiDrawArraysWEBGL: [3, 4], multiDrawElementsWEBGL: [1, 2],
    multiDrawArraysInstancedWEBGL: [3, 4, 5, 6], multiDrawElementsInstancedWEBGL: [1, 2, 6, 7],
  };
  const wrapped = new WeakSet();
  gl2.getExtension = function (name) {
    const gl = this, ext = getExtension.call(gl, name);
    if (ext && name === 'WEBGL_multi_draw' && !wrapped.has(ext)) {
      wrapped.add(ext);
      for (const [key, [c, co, n, no]] of Object.entries(multi)) {
        wrap(ext, key, (...a) => {
          for (let i = 0; i < a[a.length - 1]; i++) add(gl, a[0], a[c][a[co] + i], n ? a[n][a[no] + i] : 1);
          if (frame) frame.calls++;
        });
      }
    }
    return ext;
  };

  // RAF_CAP runs all queued callbacks together at most `cap` times a second.
  const native = window.requestAnimationFrame.bind(window);
  let schedule = native;
  if (cap) {
    const queue = new Map();
    let id = 0, waiting = false, last = 0;
    const pump = ts => {
      if (ts - last < 1000 / cap - 2) return native(pump);
      last = ts;
      for (const [key, cb] of [...queue]) if (queue.delete(key)) {
        try { cb(ts); } catch (e) { setTimeout(() => { throw e; }); }
      }
      waiting = queue.size > 0;
      if (waiting) native(pump);
    };
    schedule = cb => {
      queue.set(++id, cb);
      if (!waiting) { waiting = true; native(pump); }
      return id;
    };
    window.cancelAnimationFrame = key => { queue.delete(key); };
  }
  window.requestAnimationFrame = cb => schedule(ts => {
    perf.poll();
    const current = frame = { gl: null, query: null, calls: 0, triangles: 0 };
    const start = performance.now();
    try {
      cb(ts);
    } finally {
      const { gl, query, calls, triangles } = current;
      const row = { t: start, cpu: performance.now() - start, calls, triangles, gpu: null };
      if (query) {
        gl.endQuery(TIME_ELAPSED);
        perf.pending.push({ gl, query, row });
      }
      frame = null;
      if (calls) { perf.rows?.push(row); perf.onFrame?.(); }
    }
  });
}

function median(values) {
  const [first] = values;
  if (typeof first === 'number') {
    const s = values.filter(v => v != null).sort((a, b) => a - b);
    return +((s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2).toFixed(2);
  }
  if (Array.isArray(first)) return first.map((_, i) => median(values.map(v => v[i])));
  if (first && typeof first === 'object') return Object.fromEntries(Object.keys(first).map(k => [k, median(values.map(v => v[k]))]));
  const count = v => values.filter(x => x === v).length;
  return values.reduce((best, v) => count(v) > count(best) ? v : best);
}

const selected = profiles.filter(([name]) => process.argv.length < 3 || process.argv.slice(2).includes(name));
if (!selected.length) throw new Error('Choose ' + profiles.map(p => p[0]).join(', '));
const server = await preview({ ...config, preview: { host: '127.0.0.1', port: 0 } });
let browser;

async function open([name, width, height, deviceScaleFactor, rate, cores, memory, gpu, userAgent], errors) {
  const mobile = width < 600;
  const page = await browser.newPage({
    viewport: { width, height }, deviceScaleFactor, hasTouch: mobile, isMobile: mobile, ...(userAgent && { userAgent }),
  });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  // Software GL has to report itself, or the app cannot detect it.
  await page.addInitScript(instrument, { cores, memory, cap, gpu: process.env.SOFTWARE ? undefined : gpu });
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForFunction(() => window.__world?.store.getState().sceneReady, null, { timeout: 90000 });
  return { page, cdp };
}

async function measure(profile) {
  const errors = [];
  const { page, cdp } = await open(profile, errors);
  const ready = await page.evaluate(() => Math.round(performance.now()));
  const state = () => page.evaluate(() => {
    const { gl } = window.__world.three.get(), ctx = gl.getContext();
    return { tier: gl.domElement.dataset.quality ?? null, pixels: [ctx.drawingBufferWidth, ctx.drawingBufferHeight] };
  });
  const initial = await state();
  await page.waitForTimeout(5000);
  const start = await state();
  if (process.env.CPU_PROFILE) {
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.start');
  }
  const result = await page.evaluate(async () => {
    const { three, store } = window.__world;
    const { gl, controls } = three.get();
    const ctx = gl.getContext(), perf = window.__perf;
    ctx.getExtension('WEBGL_debug_renderer_info');
    const renderer = perf.getParameter.call(ctx, 0x9246);
    const reported = ctx.getParameter(0x9246);
    const gpuTimer = !!ctx.getExtension('EXT_disjoint_timer_query_webgl2');
    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
    const stat = (values, digits = 2) => {
      if (!values.length) return [null, null];
      const s = [...values].sort((a, b) => a - b);
      return [+(s.reduce((a, b) => a + b, 0) / s.length).toFixed(digits), +s[Math.floor(s.length * .95)].toFixed(digits)];
    };
    const record = async (duration, onFrame = null) => {
      const rows = perf.rows = [];
      perf.onFrame = onFrame;
      await sleep(duration);
      perf.rows = perf.onFrame = null;
      for (let i = 0; i < 100 && perf.pending.some(p => rows.includes(p.row)); i++) {
        await sleep(20);
        perf.poll();
      }
      return rows;
    };
    const orbit = async duration => {
      const azimuth = controls.getAzimuthalAngle(), t0 = performance.now();
      controls.dispatchEvent({ type: 'start' });
      const rows = await record(duration, () => {
        controls.enableDamping = false; // land on the angle exactly, so every build shows the same view
        controls.setAzimuthalAngle(azimuth + 0.7 * Math.sin((performance.now() - t0) * Math.PI * 2 / duration));
        controls.enableDamping = true;
      });
      if (rows.length < 2) throw new Error('Insufficient frames for measurement');
      const [ms, p95] = stat(rows.slice(1).map((r, i) => r.t - rows[i].t));
      const [cpuMs, cpuP95] = stat(rows.map(r => r.cpu));
      const [gpuMs, gpuP95] = stat(rows.filter(r => r.gpu != null).map(r => r.gpu), 3);
      return {
        fps: +(1000 / ms).toFixed(1), ms, p95, cpuMs, cpuP95, gpuMs, gpuP95,
        calls: Math.round(stat(rows.map(r => r.calls))[0]), triangles: Math.round(stat(rows.map(r => r.triangles))[0]),
        tier: gl.domElement.dataset.quality ?? null, pixels: [ctx.drawingBufferWidth, ctx.drawingBufferHeight],
        frames: rows.length,
      };
    };
    // Kept for after the CPU throttle is lifted.
    perf.idle = async () => {
      const idle = async () => {
        await sleep(6000);
        return +((await record(5000)).length / 5).toFixed(1);
      };
      const focus = await idle();
      store.getState().resetCamera();
      return { map: await idle(), focus };
    };
    await orbit(2000);
    const map = await orbit(6000);
    controls.dispatchEvent({ type: 'end' });
    store.getState().select('spawn');
    await sleep(2200);
    const focus = await orbit(4000);
    controls.dispatchEvent({ type: 'end' });
    return { renderer, reported, gpuTimer, map, focus };
  });
  if (process.env.CPU_PROFILE) {
    const { profile: trace } = await cdp.send('Profiler.stop');
    await writeFile(outDir + '/' + profile[0] + '.cpuprofile', JSON.stringify(trace));
  }
  // Emulated CPU throttling fires timers ~100 ms late on a sleeping page, which would understate idle frame rates.
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  result.idle = await page.evaluate(() => window.__perf.idle());
  const end = await state();
  await page.close();
  if (errors.length) process.exitCode = 1;
  return { ready, initial, start, end, ...result, errors };
}

async function shoot(profile) {
  const errors = [];
  const { page } = await open(profile, errors);
  const tiers = {};
  const shot = async (kind, wait) => {
    await page.waitForTimeout(wait);
    await page.screenshot({ path: outDir + '/' + profile[0] + '-' + kind + '.png', timeout: 90000 });
    tiers[kind] = await page.evaluate(() => window.__world.three.get().gl.domElement.dataset.quality ?? null);
  };
  await shot('map', 6000);
  await page.evaluate(() => window.__world.store.getState().select('spawn'));
  await shot('focus', 2600);
  await page.evaluate(() => {
    window.__world.store.getState().resetCamera();
    window.__world.store.getState().setTime(1);
  });
  await shot('night', 4000);
  await page.close();
  console.log(profile[0], 'shots', JSON.stringify(tiers), errors.join(' | '));
}

try {
  browser = await chromium.launch({
    channel: process.env.CHANNEL || 'chrome',
    args: process.env.SOFTWARE ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--enable-gpu'],
  });
  console.log('Chromium', browser.version());
  const raw = selected.map(() => []);
  // Rounds are the outer loop so slow drift on the machine spreads across profiles.
  for (let run = 0; run < runs; run++) {
    for (const [i, profile] of selected.entries()) {
      raw[i].push(await measure(profile));
      console.log(profile[0], run + 1, JSON.stringify(raw[i].at(-1)));
      const results = selected.map(([name], j) => raw[j].length && {
        name, software: !!process.env.SOFTWARE, rafCap: cap || null, chromium: browser.version(),
        median: median(raw[j]), runs: raw[j],
      }).filter(Boolean);
      await writeFile(outDir + '/results.json', JSON.stringify(results, null, 2));
    }
  }
  if (process.env.SHOTS) for (const profile of selected) await shoot(profile);
} finally {
  await browser?.close();
  await server.close();
}
