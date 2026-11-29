#!/usr/bin/env node
/**
 * #51 real-time 3D characters: one game-ready GLB per character from the Meshy sources.
 *
 *   art-src/meshy/<name>/rigged.glb   mesh + skin (the base)
 *   …/walking.glb running.glb attack.glb anims.glb   clips (same rig) → merged in, renamed
 *
 * Every clip is made in-place (the hips' ground drift is locked; the bob stays), the
 * mesh is simplified to ~TARGET_TRIS, textures go to ≤1024 px WebP, unused data is
 * pruned. Output: public/assets/chars3d/<name>.glb + src/game/chars3d.gen.ts (clip
 * names, lengths, the model's height) for the runtime.
 *
 * Deps live in art-src/renderdeps (git-ignored): @gltf-transform/core|functions|extensions,
 * meshoptimizer, sharp.   Usage: node tools/art/build_chars3d.mjs [name …]
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DEPS = path.join(ROOT, 'art-src/renderdeps');
const req = createRequire(path.join(DEPS, 'package.json'));
const imp = (m) => import(pathToFileURL(req.resolve(m)).href);
const { NodeIO } = await imp('@gltf-transform/core');
const { ALL_EXTENSIONS } = await imp('@gltf-transform/extensions');
const { dedup, prune, resample, simplify, weld, textureCompress, meshopt, quantize } = await imp('@gltf-transform/functions');
const { MeshoptSimplifier, MeshoptEncoder } = await imp('meshoptimizer');
const sharp = req('sharp');

const SRC = path.join(ROOT, 'art-src/meshy');
const OUT = path.join(ROOT, 'public/assets/chars3d');
const GEN = path.join(ROOT, 'src/game/chars3d.gen.ts');
const TARGET_TRIS = { default: 8000, boss: 11000 };
const BOSSES = new Set(['butcher', 'broodmother', 'warden', 'bloater', 'screamer']);
const TEX = 1024;

await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

/** canonical clip names the runtime asks for */
function canon(file, name) {
  const n = name.toLowerCase();
  if (file === 'walking') return 'walk';
  if (file === 'running') return 'run';
  if (file === 'attack') return 'attack';
  if (/dead|death|dying/.test(n)) return 'death';
  if (/shoot|rifle|aim|gun/.test(n) && /walk/.test(n)) return 'shootwalk';
  if (/stagger|stumble|hit|react/.test(n)) return /walk/.test(n) ? 'stumble' : 'stagger';
  if (/idle|breath/.test(n)) return 'idle';
  return n.replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 24);
}

function triCount(doc) {
  let t = 0;
  for (const m of doc.getRoot().listMeshes())
    for (const p of m.listPrimitives()) t += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3;
  return Math.round(t);
}

/** Copy every animation of `srcDoc` into `doc`, retargeting channels by node name. */
function mergeClips(doc, srcDoc, file, seen) {
  const byName = new Map(doc.getRoot().listNodes().map((n) => [n.getName(), n]));
  const buffer = doc.getRoot().listBuffers()[0];
  const out = [];
  for (const a of srcDoc.getRoot().listAnimations()) {
    let name = canon(file, a.getName());
    if (seen.has(name)) continue; // first wins (walking.glb's walk beats an extra "walk" in anims.glb)
    seen.add(name);
    const anim = doc.createAnimation(name);
    for (const ch of a.listChannels()) {
      const target = ch.getTargetNode() && byName.get(ch.getTargetNode().getName());
      if (!target) continue;
      const s = ch.getSampler();
      const copy = (acc) => doc.createAccessor().setType(acc.getType()).setArray(acc.getArray().slice()).setBuffer(buffer);
      const sampler = doc.createAnimationSampler().setInput(copy(s.getInput())).setOutput(copy(s.getOutput())).setInterpolation(s.getInterpolation());
      anim.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(target).setTargetPath(ch.getTargetPath()).setSampler(sampler));
    }
    out.push(name);
  }
  return out;
}

/** In-place clips: lock the hips' horizontal drift (x/z), keep the bob (y). */
function inPlace(doc) {
  for (const a of doc.getRoot().listAnimations()) {
    for (const ch of a.listChannels()) {
      if (ch.getTargetPath() !== 'translation') continue;
      const node = ch.getTargetNode();
      if (!node || !/hip|pelvis|root/i.test(node.getName())) continue;
      const out = ch.getSampler().getOutput();
      const arr = out.getArray();
      const x0 = arr[0];
      const z0 = arr[2];
      for (let i = 0; i < arr.length; i += 3) {
        arr[i] = x0;
        arr[i + 2] = z0;
      }
      out.setArray(arr);
    }
  }
}

function duration(a) {
  let mx = 0;
  for (const s of a.listSamplers()) {
    const inp = s.getInput().getArray();
    mx = Math.max(mx, inp[inp.length - 1]);
  }
  return Math.round(mx * 1000) / 1000;
}

/** Height of the bind pose (glTF y-up), from the mesh's position bounds × node scale. */
function heightOf(doc) {
  let lo = Infinity;
  let hi = -Infinity;
  for (const m of doc.getRoot().listMeshes())
    for (const p of m.listPrimitives()) {
      const pos = p.getAttribute('POSITION');
      lo = Math.min(lo, pos.getMin([0, 0, 0])[1]);
      hi = Math.max(hi, pos.getMax([0, 0, 0])[1]);
    }
  return { lo, hi };
}

async function build(name) {
  const dir = path.join(SRC, name);
  const doc = await io.read(path.join(dir, 'rigged.glb'));
  for (const a of doc.getRoot().listAnimations()) a.dispose(); // the rig's T-pose stub
  const seen = new Set();
  const clips = [];
  for (const file of ['walking', 'running', 'attack', 'anims']) {
    const p = path.join(dir, `${file}.glb`);
    if (!fs.existsSync(p)) continue;
    clips.push(...mergeClips(doc, await io.read(p), file, seen));
  }
  inPlace(doc);
  const before = triCount(doc);
  const target = BOSSES.has(name) ? TARGET_TRIS.boss : TARGET_TRIS.default;
  await MeshoptSimplifier.ready;
  await doc.transform(
    weld(),
    simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, target / before), error: 0.03 }),
    resample(),
    dedup(),
    prune(),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [TEX, TEX], quality: 86 }),
  );
  const tris = triCount(doc);
  const box = heightOf(doc); // (measured before quantization rescales the positions)
  await MeshoptEncoder.ready;
  await doc.transform(quantize(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  fs.mkdirSync(OUT, { recursive: true });
  const out = path.join(OUT, `${name}.glb`);
  await io.write(out, doc);
  const { lo, hi } = box;
  const meta = {
    tris,
    height: Math.round((hi - lo) * 1000) / 1000,
    clips: Object.fromEntries(doc.getRoot().listAnimations().map((a) => [a.getName(), duration(a)])),
    bytes: fs.statSync(out).size,
  };
  console.log(`${name.padEnd(12)} ${before} → ${meta.tris} tris, ${(meta.bytes / 1048576).toFixed(2)} MB, clips ${Object.keys(meta.clips).join(' ')}`);
  return meta;
}

const names = process.argv.slice(2).length ? process.argv.slice(2) : fs.readdirSync(SRC).filter((n) => fs.existsSync(path.join(SRC, n, 'rigged.glb')));
const all = fs.existsSync(GEN) ? JSON.parse(fs.readFileSync(GEN, 'utf8').replace(/^[\s\S]*?=\s*/, '').replace(/;\s*$/, '')) : {};
for (const n of names) all[n] = await build(n);
fs.writeFileSync(
  GEN,
  `// generated by tools/art/build_chars3d.mjs — do not edit\nexport interface Char3DMeta { tris: number; height: number; clips: Record<string, number>; bytes: number }\nexport const CHAR3D: Record<string, Char3DMeta> = ${JSON.stringify(all, null, 2)};\n`,
);
