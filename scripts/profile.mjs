import { chromium } from 'playwright-core';
import { build, preview } from 'vite';
import { writeFile } from 'node:fs/promises';

// Instrument a separate, minified production build. The normal public build has no probe.
const outDir = 'node_modules/.tmp/profile';
const config = { build: { outDir, emptyOutDir: true }, logLevel: 'error' };
await build({
  ...config,
  plugins: [{
    name: 'profile-world', enforce: 'pre',
    transform(code, id) {
      if (id.endsWith('/WorldCanvas.tsx')) return code.replace('import.meta.env.DEV && <DevProbe />', '<DevProbe />');
    },
  }],
});
const server = await preview({ ...config, preview: { host: '127.0.0.1', port: 0 } });
let browser;
const profiles = [
  ['desktop', 1920, 1080, 1, 1, 16, 8],
  ['laptop', 1366, 768, 1.25, 4, 8, 8],
  ['phone', 390, 844, 3, 4, 8, 4],
  ['budget', 360, 800, 2, 8, 4, 2],
];
const results = [];
try {
  browser = await chromium.launch({
    channel: process.env.CHANNEL || 'chrome',
    args: process.env.SOFTWARE ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--enable-gpu'],
  });
  console.log('Chromium', browser.version());
  for (const [name, width, height, deviceScaleFactor, rate, cores, memory] of profiles) {
    if (process.argv.length > 2 && !process.argv.slice(2).includes(name)) continue;
    const mobile = width < 600;
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor, hasTouch: mobile, isMobile: mobile });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    await page.addInitScript(({ cores, memory }) => {
      Object.defineProperty(navigator, 'hardwareConcurrency', { value: cores });
      Object.defineProperty(navigator, 'deviceMemory', { value: memory });
    }, { cores, memory });
    await page.goto(server.resolvedUrls.local[0]);
    await page.waitForFunction(() => window.__world?.store.getState().sceneReady, null, { timeout: 60000 });
    const ready = await page.evaluate(() => Math.round(performance.now()));
    await page.waitForTimeout(5000);
    if (process.env.CPU_PROFILE) {
      await cdp.send('Profiler.enable');
      await cdp.send('Profiler.start');
    }
    const result = await page.evaluate(async () => {
      const { three, store } = window.__world;
      const { gl, scene, controls } = three.get();
      const ctx = gl.getContext();
      const debug = ctx.getExtension('WEBGL_debug_renderer_info');
      const renderer = debug && ctx.getParameter(debug.UNMASKED_RENDERER_WEBGL);
      const start = controls.getAzimuthalAngle();
      const sample = duration => new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Renderer stopped during camera motion')), duration + 15000);
        const rows = [];
        const t0 = performance.now();
        let last;
        scene.onAfterRender = () => {
          const now = performance.now();
          const { calls, triangles } = gl.info.render;
          if (last) rows.push({ dt: now - last, calls, triangles });
          last = now;
          if (now - t0 < duration) {
            controls.setAzimuthalAngle(start + 0.7 * Math.sin((now - t0) * Math.PI * 2 / duration));
            return;
          }
          clearTimeout(timeout);
          scene.onAfterRender = () => {};
          if (!rows.length) return reject(new Error('Insufficient frames for measurement'));
          const mean = key => rows.reduce((sum, row) => sum + row[key], 0) / rows.length;
          const sorted = rows.map(r => r.dt).sort((a, b) => a - b);
          resolve({
            fps: +(1000 / mean('dt')).toFixed(1), ms: +mean('dt').toFixed(2),
            p95: +sorted[Math.floor(sorted.length * .95)].toFixed(2),
            calls: Math.round(mean('calls')), triangles: Math.round(mean('triangles')),
            pixels: [ctx.drawingBufferWidth, ctx.drawingBufferHeight],
            tier: gl.domElement.dataset.quality, frames: rows.length,
          });
        };
      });
      controls.dispatchEvent({ type: 'start' });
      await sample(2000);
      const map = await sample(6000);
      controls.dispatchEvent({ type: 'end' });
      store.getState().select('spawn');
      await new Promise(resolve => setTimeout(resolve, 2200));
      controls.dispatchEvent({ type: 'start' });
      const focus = await sample(4000);
      controls.dispatchEvent({ type: 'end' });
      return { renderer, map, focus };
    });
    if (process.env.CPU_PROFILE) {
      const { profile } = await cdp.send('Profiler.stop');
      await writeFile(outDir + '/' + name + '.cpuprofile', JSON.stringify(profile));
    }
    results.push({ name, ready, ...result, errors });
    console.log(JSON.stringify(results.at(-1)));
    if (errors.length) process.exitCode = 1;
    if (process.env.SHOTS) {
      await page.screenshot({ path: outDir + '/' + name + '-focus.png' });
      await page.evaluate(() => window.__world.store.getState().resetCamera());
      await page.waitForTimeout(2400);
      await page.screenshot({ path: outDir + '/' + name + '.png' });
    }
    await page.close();
  }
  if (!results.length) throw new Error('Choose desktop, laptop, phone or budget');
  await writeFile(outDir + '/results.json', JSON.stringify(results, null, 2));
} finally {
  await browser?.close();
  await server.close();
}
