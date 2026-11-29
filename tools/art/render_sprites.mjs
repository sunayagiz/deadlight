#!/usr/bin/env node
/**
 * Deadlight — render Meshy characters into top-down sprite frames.
 *
 *   node tools/art/render_sprites.mjs [name ...]
 *
 * Needs: art-src/meshy/<name>/anims.glb (tools/art/meshy_char.py) and three.js in
 * art-src/renderdeps (npm i --prefix art-src/renderdeps three@0.170.0).
 * Writes art-src/frames/<name>/{loop_<i>.png, death_<i>.png, attack_<i>.png, dead.png, meta.json};
 * tools/art/pack_sprites.py turns those into the game spritesheets.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ALL = ['player', 'shambler', 'runner', 'brute', 'bloater', 'screamer', 'hound', 'spitter', 'boomer', 'stalker', 'armored', 'butcher', 'broodmother', 'warden'];
const names = process.argv.slice(2).length ? process.argv.slice(2) : ALL;
const FRAMES = 16;
/** How the facing is measured: the player aims along the hands, the hound along its spine. */
const MODE = { player: 'hands', hound: 'quad' };
/** Force a clip (0 = primary, 1 = alt) when the auto pick (straightest facing) is wrong. */
const FORCE_CLIP = {};
const PX = 512; // render size (the packer downsamples → anti-aliased)
const DEATH_FRAMES = 8; // the fall (last frame = the corpse)
const ATTACK_FRAMES = 8; // the claw / lunge loop
const ATTACK_ZOOM = 1.3; // attack poses reach further than the walk: render a wider view
/** Which body axis the attack frames are locked to (default: the hands — the strike points east). */
const ATTACK_LOCK = {};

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
  args: ['--use-angle=metal', '--enable-webgl', '--ignore-gpu-blocklist', '--no-first-run', '--mute-audio'],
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
    // the fall: from the moment the hips drop to the end of the death clip, turned so the
    // body starts the fall facing east like the walk (its last frame is the corpse)
    const dc = info.clips[nClips - 1];
    const fall = await page.evaluate((ci, m) => window.fallStart(ci, m), nClips - 1, mode);
    const deathSpan = (fall.tEnd - fall.t0) * (DEATH_FRAMES / (DEATH_FRAMES - 1));
    const death = await page.evaluate(
      (ci, n, px, e, span, turn, t0) => window.renderClip(ci, n, px, e, null, 1, span, turn, null, t0),
      nClips - 1, DEATH_FRAMES, PX, deadExtent, deathSpan, fall.facing, fall.t0,
    );
    death.forEach((u, i) => save(`death_${i}.png`, u));
    // the attack (zombies): a separate clip on the same rig, same facing + scale as the walk
    let attackSec = null;
    const atk = `/art-src/meshy/${name}/attack.glb`;
    if (fs.existsSync(path.join(ROOT, atk))) {
      const ai = await page.evaluate((u) => window.loadChar(u), atk);
      attackSec = ai.clips[0].duration;
      const frames = await page.evaluate(
        (n, px, e, turn, m) => window.renderClip(0, n, px, e, null, 1, null, turn, m),
        ATTACK_FRAMES, PX, loopExtent * ATTACK_ZOOM, pick.facing, ATTACK_LOCK[name] ?? (mode === 'quad' ? 'quad' : 'hands'),
      );
      frames.forEach((u, i) => save(`attack_${i}.png`, u));
    }
    fs.writeFileSync(path.join(out, 'meta.json'), JSON.stringify({ ...info, clip: info.clips[pick.ci].name, loopSec: pick.period, hand, loopExtent, deadExtent, px: PX, frames: FRAMES, deathFrames: DEATH_FRAMES, deathSec: fall.tEnd - fall.t0, attackFrames: attackSec ? ATTACK_FRAMES : 0, attackSec, attackExtent: loopExtent * ATTACK_ZOOM }, null, 2));
    console.log(`== ${name}: using ${info.clips[pick.ci].name}, stride ${pick.period.toFixed(2)}s | h=${sy.toFixed(2)}m`);
  }
} finally {
  await browser.close();
  server.close();
}
