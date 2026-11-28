#!/usr/bin/env node
/**
 * Deadlight — render Meshy characters into top-down sprite frames.
 *
 *   node tools/art/render_sprites.mjs [name ...]
 *
 * Needs: art-src/meshy/<name>/anims.glb (tools/art/meshy_char.py) and three.js in
 * art-src/renderdeps (npm i --prefix art-src/renderdeps three@0.170.0).
 * Writes art-src/frames/<name>/{loop_<i>.png, alt_<i>.png, dead.png, meta.json};
 * tools/art/pack_sprites.py turns those into the game spritesheets.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ALL = ['player', 'shambler', 'runner', 'brute', 'bloater', 'screamer', 'hound', 'spitter', 'boomer', 'stalker', 'armored'];
const names = process.argv.slice(2).length ? process.argv.slice(2) : ALL;
const FRAMES = 16;
/** How the facing is measured: the player aims along the hands, the hound along its spine. */
const MODE = { player: 'hands', hound: 'quad' };
/** Force a clip (0 = primary, 1 = alt) when the auto pick (straightest facing) is wrong. */
const FORCE_CLIP = {};
const PX = 512; // render size (the packer downsamples → anti-aliased)

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] ?? 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: ['--use-angle=metal', '--enable-webgl', '--ignore-gpu-blocklist', '--no-first-run'],
});
try {
  const page = await browser.newPage();
  page.on('console', (m) => console.log('  [page]', m.text()));
  page.on('pageerror', (e) => console.log('  [page error]', e.message));
  await page.goto(`http://127.0.0.1:${port}/tools/art/render.html`);
  await page.waitForFunction('window.ready === true', { timeout: 30000 });
  for (const name of names) {
    const glb = `/art-src/meshy/${name}/anims.glb`;
    if (!fs.existsSync(path.join(ROOT, glb))) {
      console.log(`-- ${name}: no anims.glb yet, skipped`);
      continue;
    }
    const info = await page.evaluate((u) => window.loadChar(u), glb);
    const [sx, sy, sz] = info.size;
    const loopExtent = Math.max(sx, sz, sy * 0.75) * 1.35;
    const deadExtent = Math.max(sx, sy, sz) * 2.1;
    const out = path.join(ROOT, 'art-src', 'frames', name);
    fs.mkdirSync(out, { recursive: true });
    const save = (file, url) => fs.writeFileSync(path.join(out, file), Buffer.from(url.split(',')[1], 'base64'));
    const nClips = info.clips.length;
    const mode = MODE[name] ?? 'hips';
    const cands = [];
    for (let ci = 0; ci < Math.max(1, nClips - 1); ci++) cands.push({ ci, ...(await page.evaluate((c, m) => window.analyze(c, m), ci, mode)) });
    for (const c of cands) console.log(`   ${name} clip ${c.ci} ${info.clips[c.ci].name}: ${c.duration.toFixed(2)}s period ${c.period.toFixed(2)}s facing ${(c.facing * 57.3).toFixed(0)}° spread ${(c.spread * 57.3).toFixed(0)}°`);
    if (process.env.DBG) for (const c of cands) console.log('     dbg', c.dbg);
    let pick = cands[0];
    if (FORCE_CLIP[name] !== undefined) pick = cands[FORCE_CLIP[name]];
    else if (cands[1] && pick.spread > 0.45 && cands[1].spread < pick.spread * 0.7) pick = cands[1];
    const loop = await page.evaluate(
      (ci, n, px, e, span, turn) => window.renderClip(ci, n, px, e, null, 1, span, turn),
      pick.ci, FRAMES, PX, loopExtent, pick.period, pick.facing,
    );
    loop.forEach((u, i) => save(`loop_${i}.png`, u));
    const hand = await page.evaluate(() => window.lastHands);
    const dead = await page.evaluate((ci, px, e) => window.renderClip(ci, 1, px, e, 1), nClips - 1, PX, deadExtent);
    save('dead.png', dead[0]);
    fs.writeFileSync(path.join(out, 'meta.json'), JSON.stringify({ ...info, clip: info.clips[pick.ci].name, loopSec: pick.period, hand, loopExtent, deadExtent, px: PX, frames: FRAMES }, null, 2));
    console.log(`== ${name}: using ${info.clips[pick.ci].name}, stride ${pick.period.toFixed(2)}s | h=${sy.toFixed(2)}m`);
  }
} finally {
  await browser.close();
  server.close();
}
