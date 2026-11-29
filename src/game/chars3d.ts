import Phaser from 'phaser';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CHAR3D } from './chars3d.gen';
import { GAIT } from './chars3d.data';

/**
 * #51 real-time 3D characters. The Meshy models (rigged, with their clips — see
 * tools/art/build_chars3d.mjs) are drawn by three.js on Phaser's own WebGL context:
 * an Extern renders the cast into a screen-sized render target and lays it over the
 * world (above the darkness and the standing walls — the characters light
 * themselves, from the same lights the world uses).
 *
 * The view is 3/4: every character leans back toward the camera by TILT, so you see
 * faces, chests and legs instead of the tops of heads, while their feet stay exactly
 * on their sim positions. Each one blends its own clips (walk / run / attack / death,
 * plus its signature gait), flashes white when hit, and gets a little variation in
 * tone and build.
 */

export type ActorMode = 'move' | 'attack' | 'death' | 'downed' | 'shoot';

export interface Actor3D {
  key: string; // stable id ('p0', 'e12', 'c33' …)
  type: string; // model name
  x: number; // ground position (world px)
  y: number;
  face: number; // facing (game angle: atan2(dy, dx))
  speed: number; // 0 = still, 1 = its normal pace, > 1.35 runs
  mode: ActorMode;
  flash: number; // 0..1 hit flash
  tint: number; // elite colour (0xffffff = none)
  size: number; // how tall it stands (world px)
  alpha: number;
  /** what it holds (survivors): the weapon art in its right hand, barrel along its facing */
  weapon?: { key: string; len: number; tint: number; melee: boolean; kick?: number }; // kick: #55 recoil 0..1 (1 = the instant it fired)
}

export interface Light3D {
  kind: 'spot' | 'point';
  x: number;
  y: number;
  h: number; // height above the floor (world px)
  color: number;
  power: number; // ~0..2
  reach: number; // world px
  ang?: number; // spot: aim
  half?: number; // spot: half-angle
}

const TILT = 0.92; // rad the cast leans back toward the camera (≈ 53°: a 3/4 view)
/** How far up the screen (world px) a point `h` px above the floor shows on the leaning cast. */
export const rise = (h: number): number => h * Math.sin(TILT);
const MAX_SPOTS = 4;
const MAX_POINTS = 8;

interface Template {
  root: THREE.Object3D;
  clips: Map<string, THREE.AnimationClip>;
  height: number;
  foot: number;
}

interface Instance {
  type: string;
  tilt: THREE.Group;
  yaw: THREE.Group;
  model: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  actions: Map<string, THREE.AnimationAction>;
  current: string;
  mats: THREE.MeshStandardMaterial[];
  vary: { tone: THREE.Color; scale: number };
  seen: number;
  hand: THREE.Object3D | null; // the right hand bone (where a weapon is held)
  gun: THREE.Mesh | null;
  gunKey: string;
  /** the held gun's muzzle this frame, on screen (world px) + the barrel's on-screen angle */
  tip: { x: number; y: number; ang: number } | null;
}

/** A weapon card: grip (the sprite's 0.16 / 0.5 point) at the origin, barrel along +Z, top side to +X (the holder's left). */
const GUN_GEO = new THREE.PlaneGeometry(1, 1).translate(0.34, 0, 0).rotateX(-Math.PI / 2).rotateY(-Math.PI / 2);
const GUN_TIP = 0.84; // the card's far end (its muzzle), in card lengths from the grip
const GUN_KICK_BACK = 0.2; // #55 at full recoil the gun slides back this share of its length ...
const GUN_KICK_FLIP = 0.3; // ... and its muzzle flips up this many radians
const GUN_SCALE = 1.3; // the sprites' lengths were set against the old top-down bodies; held by a standing figure they read short
const tmpV = new THREE.Vector3();
const tmpG = new THREE.Vector3();

/**
 * three r162 still runs on WebGL1 (Phaser's context) except for its skinning chunk,
 * which reads the bone texture with GLSL 3 (textureSize / texelFetch). Swap in the
 * classic GLSL 1 version. Every one of our rigs has 24 bones → a 12×12 bone texture
 * (Skeleton.computeBoneTexture); load() refuses a rig that would need another size.
 */
const BONE_TEX = 12;
function useWebGL1Skinning(): void {
  THREE.ShaderChunk.skinning_pars_vertex = `
#ifdef USE_SKINNING
  uniform mat4 bindMatrix;
  uniform mat4 bindMatrixInverse;
  uniform highp sampler2D boneTexture;
  mat4 getBoneMatrix( const in float i ) {
    float size = ${BONE_TEX}.0;
    float j = i * 4.0;
    float x = mod( j, size );
    float y = floor( j / size );
    float d = 1.0 / size;
    y = d * ( y + 0.5 );
    vec4 v1 = texture2D( boneTexture, vec2( d * ( x + 0.5 ), y ) );
    vec4 v2 = texture2D( boneTexture, vec2( d * ( x + 1.5 ), y ) );
    vec4 v3 = texture2D( boneTexture, vec2( d * ( x + 2.5 ), y ) );
    vec4 v4 = texture2D( boneTexture, vec2( d * ( x + 3.5 ), y ) );
    return mat4( v1, v2, v3, v4 );
  }
#endif
`;
}
const boneTexSize = (bones: number): number => Math.max(4, Math.ceil(Math.sqrt(bones * 4) / 4) * 4);

const hash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967295;
};

export class Chars3D {
  readonly ext: Phaser.GameObjects.Extern;
  ready = false;
  failed = false;
  enabled = true;
  /** render-target pixels per canvas pixel: 2 = supersampled (smooth edges on 1× screens) */
  supersample = 1;
  private three: THREE.WebGLRenderer;
  private scene3 = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 6000);
  private rt: THREE.WebGLRenderTarget;
  private templates = new Map<string, Template>();
  private live = new Map<string, Instance>();
  private ambient = new THREE.AmbientLight(0x9aa6c2, 0.5);
  private hemi = new THREE.HemisphereLight(0x8fa0c0, 0x2a2018, 0.35);
  private moon = new THREE.DirectionalLight(0xaebbd8, 0.4); // a soft key from above-front: form, even in the dark
  private rim = new THREE.DirectionalLight(0x9fc4ff, 0.6); // a cold edge from behind: silhouettes read against the floor
  private spots: THREE.SpotLight[] = [];
  private points: THREE.PointLight[] = [];
  private frameNo = 0;
  private gunTex = new Map<string, { tex: THREE.Texture; aspect: number }>();
  private wrap: { webGLTexture: WebGLTexture | null; isRenderTexture: boolean; flipY: boolean } | null = null;
  private wrapFor: WebGLTexture | null = null;

  constructor(
    private scene: Phaser.Scene,
    depth: number,
  ) {
    const r = scene.game.renderer as Phaser.Renderer.WebGL.WebGLRenderer;
    if (!(r.gl instanceof WebGL2RenderingContext)) useWebGL1Skinning();
    this.three = new THREE.WebGLRenderer({ canvas: scene.game.canvas, context: r.gl as WebGLRenderingContext, antialias: false, alpha: true });
    this.three.autoClear = false;
    this.three.outputColorSpace = THREE.SRGBColorSpace;
    this.three.toneMapping = THREE.ACESFilmicToneMapping;
    this.three.toneMappingExposure = 1.0;
    this.rt = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: true, stencilBuffer: false });
    // three only tone-maps + sRGB-encodes what it draws to the screen; a render target gets raw
    // linear light (which Phaser would then show as-is: everyone near-black). Flagged like an XR
    // layer, the target gets the screen's treatment (ACES + sRGB). WebGL1 keeps a plain RGBA store.
    this.rt.texture.colorSpace = THREE.SRGBColorSpace;
    (this.rt as unknown as { isXRRenderTarget: boolean }).isXRRenderTarget = true;
    this.cam.up.set(0, 0, -1); // screen-up = world north (-y)
    this.moon.position.set(-0.3, 1, 0.75);
    this.rim.position.set(0.35, 0.55, -1);
    this.scene3.add(this.ambient, this.hemi, this.moon, this.moon.target, this.rim, this.rim.target);
    for (let i = 0; i < MAX_SPOTS; i++) {
      const s = new THREE.SpotLight(0xffe2b0, 0, 600, 0.8, 0.5, 0); // decay 0: our units are pixels (a smooth cut-off at `distance` instead)
      s.visible = false;
      this.scene3.add(s, s.target);
      this.spots.push(s);
    }
    for (let i = 0; i < MAX_POINTS; i++) {
      const p = new THREE.PointLight(0xffffff, 0, 400, 0);
      p.visible = false;
      this.scene3.add(p);
      this.points.push(p);
    }
    this.ext = scene.add.extern().setDepth(depth);
    (this.ext as unknown as { render: (rr: Phaser.Renderer.WebGL.WebGLRenderer, c: Phaser.Cameras.Scene2D.Camera, m: Phaser.GameObjects.Components.TransformMatrix) => void }).render = (rr, c, m) =>
      this.render(rr, c, m);
  }

  /** Load the models the run needs (missing / broken ones just stay on their sprites). */
  async load(types: string[], base: string): Promise<void> {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    await Promise.all(
      types.map(async (t) => {
        if (!CHAR3D[t] || this.templates.has(t)) return;
        try {
          const g = await loader.loadAsync(`${base}assets/chars3d/${t}.glb`);
          const root = g.scene;
          root.traverse((o) => {
            const m = o as THREE.Mesh;
            if (m.isMesh) {
              m.frustumCulled = false; // skinned bounds lie; the cast is small anyway
              const mat = m.material as THREE.MeshStandardMaterial;
              if (mat.map) mat.map.anisotropy = 4;
              // no environment map down here: a metal-flagged surface would render black
              mat.metalness = 0;
              mat.metalnessMap = null;
              mat.roughness = Math.max(0.65, mat.roughness);
              mat.needsUpdate = true;
            }
          });
          root.updateMatrixWorld(true); // (the quantized mesh's scale lives on its node)
          let bones = 0;
          root.traverse((o) => {
            const sk = (o as THREE.SkinnedMesh).skeleton;
            if (sk) bones = Math.max(bones, sk.bones.length);
          });
          if (boneTexSize(bones) !== BONE_TEX) throw new Error(`rig of ${bones} bones (needs the ${BONE_TEX}² bone texture)`);
          const box = new THREE.Box3().setFromObject(root);
          this.templates.set(t, { root, clips: new Map(g.animations.map((a) => [a.name, a])), height: Math.max(1e-3, box.max.y - box.min.y), foot: box.min.y });
        } catch (e) {
          console.warn('chars3d: no model for', t, e);
        }
      }),
    );
    this.ready = this.templates.size > 0;
  }

  has(type: string): boolean {
    return this.templates.has(type);
  }

  /** Load one more model in the background (a new kind of zombie just showed up). */
  private loading = new Set<string>();
  ensure(type: string, base: string): void {
    if (this.templates.has(type) || this.loading.has(type) || !CHAR3D[type]) return;
    this.loading.add(type);
    void this.load([type], base);
  }

  private spawn(key: string, type: string): Instance | null {
    const t = this.templates.get(type);
    if (!t) return null;
    const model = cloneSkinned(t.root);
    const mats: THREE.MeshStandardMaterial[] = [];
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = (m.material as THREE.MeshStandardMaterial).clone();
      m.material = mat;
      mats.push(mat);
    });
    const yaw = new THREE.Group();
    const tilt = new THREE.Group();
    yaw.add(model);
    tilt.add(yaw);
    tilt.rotation.x = -TILT;
    this.scene3.add(tilt);
    const mixer = new THREE.AnimationMixer(model);
    const actions = new Map<string, THREE.AnimationAction>();
    for (const [name, clip] of t.clips) actions.set(name, mixer.clipAction(clip));
    // a little variety: tone and build differ per individual (players stay as drawn)
    const r = hash(key + type);
    const r2 = hash(type + key);
    const vary =
      type === 'player'
        ? { tone: new THREE.Color(1, 1, 1), scale: 1 }
        : { tone: new THREE.Color().setHSL(0.08 + r * 0.06, 0.12 + r2 * 0.1, 0.5).multiplyScalar(1.6).lerp(new THREE.Color(1, 1, 1), 0.55), scale: 0.9 + r * 0.2 };
    const inst: Instance = { type, tilt, yaw, model, mixer, actions, current: '', mats, vary, seen: 0, hand: model.getObjectByName('RightHand') ?? null, gun: null, gunKey: '', tip: null };
    this.live.set(key, inst);
    return inst;
  }

  private play(inst: Instance, name: string, fade = 0.18, once = false): THREE.AnimationAction | null {
    const a = inst.actions.get(name) ?? inst.actions.get('walk');
    if (!a) return null;
    const key = a.getClip().name;
    if (inst.current === key) return a;
    const prev = inst.actions.get(inst.current);
    a.reset();
    a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    a.clampWhenFinished = once;
    a.play();
    if (prev) prev.crossFadeTo(a, fade, false);
    inst.current = key;
    return a;
  }

  /** This frame's cast and lights (call every frame; rendering happens in the Extern). */
  update(actors: Actor3D[], lights: Light3D[], ambient: number, dt: number): void {
    if (!this.ready) return;
    this.frameNo++;
    for (const a of actors) {
      let inst = this.live.get(a.key);
      if (inst && inst.type !== a.type) {
        this.drop(a.key);
        inst = undefined;
      }
      inst ??= this.spawn(a.key, a.type) ?? undefined;
      if (!inst) continue;
      inst.seen = this.frameNo;
      const t = this.templates.get(a.type)!;
      const s = (a.size / t.height) * inst.vary.scale;
      inst.model.scale.setScalar(s);
      inst.model.position.y = -t.foot * s;
      inst.tilt.position.set(a.x, 0, a.y);
      inst.yaw.rotation.y = Math.atan2(Math.cos(a.face), Math.sin(a.face));
      // the clip for what it's doing
      let rate = 1;
      if (a.mode === 'death') this.play(inst, 'death', 0.12, true);
      else if (a.mode === 'downed') {
        const act = this.play(inst, 'death', 0.2, true);
        if (act) act.time = Math.min(act.time, act.getClip().duration * 0.55);
      } else if (a.mode === 'attack') this.play(inst, 'attack', 0.12);
      else if ((a.mode === 'shoot' || (a.weapon && !a.weapon.melee)) && inst.actions.has('shootwalk')) {
        // a gun stays up: the rifle walk, the rifle charge when sprinting
        if (a.speed > 1.35 && inst.actions.has('rifle_charge_inplace')) {
          this.play(inst, 'rifle_charge_inplace', 0.18);
          rate = Math.min(1.8, 0.6 + a.speed * 0.5);
        } else {
          this.play(inst, 'shootwalk', 0.15);
          rate = a.speed > 0.08 ? Math.min(1.6, 0.6 + a.speed) : 0.0001;
        }
      } else {
        const gait = a.speed > 1.35 ? 'run' : GAIT[a.type] && inst.actions.has(GAIT[a.type]) ? GAIT[a.type] : 'walk';
        this.play(inst, gait, 0.2);
        rate = a.speed > 0.06 ? Math.min(2.2, 0.45 + a.speed * 0.75) : 0.0001; // standing still holds the pose
      }
      inst.mixer.timeScale = rate;
      inst.mixer.update(dt);
      this.hold(inst, a);
      // hit flash, elite tint, fade-out
      const tone = inst.vary.tone;
      for (const m of inst.mats) {
        m.color.copy(tone);
        if (a.tint !== 0xffffff) m.color.lerp(new THREE.Color(a.tint), 0.35);
        m.emissive.setRGB(a.flash, a.flash, a.flash);
        m.transparent = a.alpha < 0.99;
        m.opacity = a.alpha;
      }
    }
    for (const [key, inst] of this.live) if (inst.seen !== this.frameNo) this.drop(key);
    // lights
    // (physical lights: a lit surface shows ≈ intensity / π)
    // (dim in the dark like the floor around them; the cold rim keeps a silhouette readable)
    this.ambient.intensity = Math.PI * (0.05 + ambient * 1.0);
    this.hemi.intensity = Math.PI * (0.05 + ambient * 0.6);
    this.moon.intensity = Math.PI * (0.1 + ambient * 1.0);
    this.rim.intensity = Math.PI * 0.55;
    let si = 0;
    let pi = 0;
    for (const l of lights) {
      if (l.kind === 'spot' && si < MAX_SPOTS) {
        const s = this.spots[si++];
        s.visible = true;
        s.color.setHex(l.color);
        s.intensity = Math.PI * 2.4 * l.power;
        s.distance = l.reach * 1.2;
        s.angle = Math.min(1.4, (l.half ?? 0.7) * 1.2);
        s.position.set(l.x, l.h, l.y);
        s.target.position.set(l.x + Math.cos(l.ang ?? 0) * 260, 20, l.y + Math.sin(l.ang ?? 0) * 260);
        s.target.updateMatrixWorld();
      } else if (l.kind === 'point' && pi < MAX_POINTS) {
        const p = this.points[pi++];
        p.visible = true;
        p.color.setHex(l.color);
        p.intensity = Math.PI * 1.6 * l.power;
        p.distance = l.reach;
        p.position.set(l.x, l.h, l.y);
      }
    }
    for (; si < MAX_SPOTS; si++) this.spots[si].visible = false;
    for (; pi < MAX_POINTS; pi++) this.points[pi].visible = false;
  }

  /** The weapon in its right hand (pointing where it faces), or nothing. */
  private hold(inst: Instance, a: Actor3D): void {
    const w = a.weapon;
    const show = !!w && !!inst.hand && a.mode !== 'death' && a.mode !== 'downed';
    inst.tip = null;
    if (!show) {
      if (inst.gun) inst.gun.visible = false;
      return;
    }
    const art = this.weaponArt(w.key);
    if (!art) return;
    if (!inst.gun) {
      const mat = new THREE.MeshStandardMaterial({ alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.55, metalness: 0 });
      inst.gun = new THREE.Mesh(GUN_GEO, mat);
      inst.gun.frustumCulled = false;
      inst.yaw.add(inst.gun);
    }
    const mat = inst.gun.material as THREE.MeshStandardMaterial;
    if (inst.gunKey !== w.key) {
      mat.map = art.tex;
      mat.needsUpdate = true;
      inst.gunKey = w.key;
    }
    mat.color.setHex(w.tint);
    mat.transparent = a.alpha < 0.99;
    mat.opacity = a.alpha;
    const len = w.len * GUN_SCALE;
    inst.gun.scale.set(len * art.aspect, 1, len); // (the card's x is its width, z its length after the rotations)
    // the hand, this frame (after the mixer moved it), in the facing frame
    inst.tilt.updateMatrixWorld(true);
    inst.hand!.getWorldPosition(tmpV);
    inst.yaw.worldToLocal(tmpV);
    inst.gun.position.copy(tmpV);
    if (w.melee) inst.gun.position.z -= len * 0.1; // a blade's grip sits a little back in the fist
    // #55 recoil: the gun slams back into the hand and its muzzle flips up, then settles
    const kick = w.melee ? 0 : Math.min(1, Math.max(0, w.kick ?? 0));
    inst.gun.position.z -= kick * len * GUN_KICK_BACK;
    inst.gun.rotation.x = -kick * GUN_KICK_FLIP;
    inst.gun.visible = true;
    // where its rounds leave, as the camera sees it (straight down: world x / z → screen x / y)
    inst.gun.updateMatrixWorld();
    inst.gun.localToWorld(tmpV.set(0, 0, GUN_TIP));
    inst.gun.localToWorld(tmpG.set(0, 0, 0));
    inst.tip = { x: tmpV.x, y: tmpV.z, ang: Math.atan2(tmpV.z - tmpG.z, tmpV.x - tmpG.x) };
  }

  /** The muzzle of what `key` holds this frame (on screen, world px), or null (no gun / not drawn). */
  muzzle(key: string): { x: number; y: number; ang: number } | null {
    return (this.enabled && this.live.get(key)?.tip) || null;
  }

  /** Debug / tests: the held gun's grip height above the floor (px, unleaned), or null. */
  gripHeight(key: string): number | null {
    const g = this.live.get(key)?.gun;
    return g && g.visible ? g.position.y : null;
  }

  /** The weapon sprite's image as a three texture (cached; null if Phaser doesn't have it). */
  private weaponArt(key: string): { tex: THREE.Texture; aspect: number } | null {
    const hit = this.gunTex.get(key);
    if (hit) return hit;
    if (!this.scene.textures.exists(key)) return null;
    const img = this.scene.textures.get(key).getSourceImage() as HTMLImageElement | HTMLCanvasElement;
    if (!img || !img.width) return null;
    const tex = new THREE.Texture(img);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = false; // (WebGL1: no mips / repeat → no power-of-two resize)
    tex.minFilter = THREE.LinearFilter;
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    const art = { tex, aspect: img.height / img.width };
    this.gunTex.set(key, art);
    return art;
  }

  private drop(key: string): void {
    const inst = this.live.get(key);
    if (!inst) return;
    inst.mixer.stopAllAction();
    this.scene3.remove(inst.tilt);
    for (const m of inst.mats) m.dispose();
    if (inst.gun) (inst.gun.material as THREE.Material).dispose();
    this.live.delete(key);
  }

  get count(): number {
    return this.live.size;
  }

  private render(renderer: Phaser.Renderer.WebGL.WebGLRenderer, camera: Phaser.Cameras.Scene2D.Camera, m: Phaser.GameObjects.Components.TransformMatrix): void {
    if (!this.enabled || !this.ready || this.live.size === 0 || !(renderer as { gl?: unknown }).gl) return;
    const gl = renderer.gl;
    const vw = camera.worldView;
    const ss = Math.max(1, Math.min(this.supersample, 4096 / Math.max(camera.width, camera.height)));
    const pw = Math.max(4, Math.round(camera.width * ss));
    const ph = Math.max(4, Math.round(camera.height * ss));
    if (this.rt.width !== pw || this.rt.height !== ph) this.rt.setSize(pw, ph);
    // the camera: straight down over the world view (the cast leans, not the camera)
    this.cam.left = -vw.width / 2;
    this.cam.right = vw.width / 2;
    this.cam.top = vw.height / 2;
    this.cam.bottom = -vw.height / 2;
    this.cam.position.set(vw.centerX, 3000, vw.centerY);
    this.cam.lookAt(vw.centerX, 0, vw.centerY);
    this.cam.updateProjectionMatrix();
    // three draws into its own target on Phaser's context, then hands GL back
    const prevFbo = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    const vp = gl.getParameter(gl.VIEWPORT) as Int32Array;
    this.three.resetState();
    this.three.setRenderTarget(this.rt);
    this.three.setClearColor(0x000000, 0);
    this.three.clear(true, true, false);
    this.three.render(this.scene3, this.cam);
    this.three.setRenderTarget(null);
    this.three.resetState();
    gl.bindFramebuffer(gl.FRAMEBUFFER, prevFbo);
    gl.viewport(vp[0], vp[1], vp[2], vp[3]);
    const pipes = renderer.pipelines;
    pipes.rebind(); // Phaser's program / blend / viewport / VAO back (the pipelines rebind their textures per flush)
    // lay the target over the world view (it carries the camera's shake + zoom like everything else)
    const tex = (this.three.properties.get(this.rt.texture) as { __webglTexture?: WebGLTexture }).__webglTexture ?? null;
    if (!tex) return;
    if (this.wrapFor !== tex) {
      this.wrap = { webGLTexture: tex, isRenderTexture: true, flipY: false };
      this.wrapFor = tex;
    }
    const pipe = pipes.set(pipes.MULTI_PIPELINE) as Phaser.Renderer.WebGL.Pipelines.MultiPipeline;
    const w = this.wrap as unknown as Phaser.Renderer.WebGL.Wrappers.WebGLTextureWrapper;
    const unit = pipe.setTexture2D(w);
    const X = (x: number, y: number): number => m.getX(x, y);
    const Y = (x: number, y: number): number => m.getY(x, y);
    const x0 = vw.x;
    const y0 = vw.y;
    const x1 = vw.right;
    const y1 = vw.bottom;
    const white = Phaser.Renderer.WebGL.Utils.getTintAppendFloatAlpha(0xffffff, 1);
    // render targets are bottom-up: v runs 1 → 0 down the screen
    pipe.batchQuad(null, X(x0, y0), Y(x0, y0), X(x0, y1), Y(x0, y1), X(x1, y1), Y(x1, y1), X(x1, y0), Y(x1, y0), 0, 1, 1, 0, white, white, white, white, 0, w, unit);
    pipe.flush();
  }

  destroy(): void {
    for (const k of [...this.live.keys()]) this.drop(k);
    for (const { tex } of this.gunTex.values()) tex.dispose();
    this.gunTex.clear();
    this.rt.dispose();
    this.ext.destroy();
  }
}
