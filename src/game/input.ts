import Phaser from 'phaser';
import { RES } from './res';
import type { DeployableKind, PlayerInput } from '../sim/types';

interface Keys {
  W: Phaser.Input.Keyboard.Key;
  A: Phaser.Input.Keyboard.Key;
  S: Phaser.Input.Keyboard.Key;
  D: Phaser.Input.Keyboard.Key;
  SPACE: Phaser.Input.Keyboard.Key;
  SHIFT: Phaser.Input.Keyboard.Key;
  F: Phaser.Input.Keyboard.Key; // interact / buy
  X: Phaser.Input.Keyboard.Key; // A9: trigger Zed-Time (when the meter is full)
  R: Phaser.Input.Keyboard.Key;
}

// A7 build-bar cycle: B steps barricade → trap → off.
const BUILD_KINDS: DeployableKind[] = ['barricade', 'trap', 'turret']; // #35 + the sentry turret (needs a kit)

/** The only place that touches raw keyboard/mouse. Everything downstream sees PlayerInput. */
export class InputCollector {
  private keys: Keys;
  private pendingSlot = -1; // weapon slot requested since the last sample
  private pendingCycle = 0;
  private pendingBuy = -1; // shop purchase requested by the HUD since the last sample
  private pendingPerk = -1; // perk-draft pick requested by the HUD since the last sample
  private pendingReroll = false; // draft reroll requested by the HUD since the last sample
  private pendingBanish = -1; // draft option to banish requested by the HUD since the last sample
  private pendingPing = false; // co-op ping requested (Z / middle-mouse) since the last sample
  private pendingReload = false; // [R] (or a touch request) → reload
  private pendingDash = false; // [Space]
  private pendingUse = false; // [F]
  private pendingAbility = false; // [X]
  private pendingThrow = false; // [G] #35: lob the throwable at the cursor
  private pendingChat = -1; // #35: quick-chat line picked on the wheel ([C] held)
  private wheel: { open: boolean; show(cx: number, cy: number): void; point(dx: number, dy: number): void; close(): number } | null = null;
  private wheelCenter = { x: 480, y: 270 };
  private buildIndex = -1; // A7 build mode: -1 = off, else index into BUILD_KINDS
  private pendingPlace: { x: number; y: number; kind: DeployableKind } | null = null; // build click since the last sample

  constructor(private scene: Phaser.Scene) {
    this.keys = scene.input.keyboard!.addKeys('W,A,S,D,SPACE,SHIFT,F,X,R') as Keys;
    // Weapon switching is captured here as edge events, then folded into the
    // per-tick PlayerInput so it travels over the network like everything else.
    scene.input.keyboard!.on('keydown', (ev: KeyboardEvent) => {
      // one-shot actions latch on the keydown EVENT (a tap shorter than a frame can't be
      // missed, unlike polling JustDown); auto-repeat from a held key is ignored
      if (!ev.repeat) {
        if (ev.code === 'Space') this.pendingDash = true;
        else if (ev.code === 'KeyF') this.pendingUse = true;
        else if (ev.code === 'KeyX') this.pendingAbility = true;
        else if (ev.code === 'KeyR') this.pendingReload = true;
        else if (ev.code === 'KeyG') this.pendingThrow = true;
        else if (ev.code === 'KeyC' && this.wheel && !this.wheel.open) this.wheel.show(this.wheelCenter.x, this.wheelCenter.y);
      }
      if (ev.key >= '1' && ev.key <= '9') this.pendingSlot = Number(ev.key) - 1;
      else if (ev.key === 'q' || ev.key === 'Q') this.pendingCycle = -1;
      else if (ev.key === 'e' || ev.key === 'E') this.pendingCycle = 1;
      else if (ev.key === 'z' || ev.key === 'Z') this.pendingPing = true; // ping at the cursor
      else if (ev.key === 'b' || ev.key === 'B') this.buildIndex = this.buildIndex >= BUILD_KINDS.length - 1 ? -1 : this.buildIndex + 1; // cycle the build bar
    });
    scene.input.keyboard!.on('keyup-C', () => {
      if (this.wheel?.open) this.pendingChat = this.wheel.close();
    });
    scene.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => {
      this.pendingCycle = dy > 0 ? 1 : -1;
    });
    scene.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (p.wasTouch) return; // touch: TouchControls owns build placement (aim stick + release)
      if (p.button === 1) this.pendingPing = true; // middle-mouse also pings (Apex muscle memory)
      else if (p.button === 0 && this.buildIndex >= 0) {
        // left-click in build mode places at the aim world point (never fires the weapon)
        const world = this.scene.cameras.main.getWorldPoint(p.x, p.y);
        this.pendingPlace = { x: world.x, y: world.y, kind: BUILD_KINDS[this.buildIndex] };
      }
    });
  }

  /** #35: the quick-chat wheel, centred at (cx, cy) in design units (moves with the layout). */
  setWheel(w: { open: boolean; show(cx: number, cy: number): void; point(dx: number, dy: number): void; close(): number }, cx: number, cy: number): void {
    this.wheel = w;
    this.wheelCenter = { x: cx, y: cy };
  }

  /** A7 — the deployable currently selected in the build bar, or null when not building (drives the preview + fire suppression). */
  buildKind(): DeployableKind | null {
    return this.buildIndex >= 0 ? BUILD_KINDS[this.buildIndex] : null;
  }

  /** HUD hooks: queue a shop purchase / perk pick to fold into the next input tick. */
  requestBuy(index: number): void {
    this.pendingBuy = index;
  }
  requestPerk(index: number): void {
    this.pendingPerk = index;
  }
  requestReroll(): void {
    this.pendingReroll = true;
  }
  requestBanish(index: number): void {
    this.pendingBanish = index;
  }
  /** A10 (touch): cycle the build bar — identical to pressing [B]. */
  requestBuildCycle(): void {
    this.buildIndex = this.buildIndex >= BUILD_KINDS.length - 1 ? -1 : this.buildIndex + 1;
  }
  /** Touch: reload the equipped weapon (tap the weapon panel) — same path as [R]. */
  requestReload(): void {
    this.pendingReload = true;
  }
  /** Touch: jump straight to an owned weapon slot (tapped weapon chip) — same path as [1-9]. */
  requestWeaponSlot(slot: number): void {
    this.pendingSlot = slot;
  }
  /** Touch: place the current build kind at a world point (aim-stick release in build mode). */
  requestPlace(x: number, y: number): void {
    if (this.buildIndex >= 0) this.pendingPlace = { x, y, kind: BUILD_KINDS[this.buildIndex] };
  }
  /** Touch shop: place a specific deployable at a world point (no build mode needed). */
  requestPlaceKind(kind: DeployableKind, x: number, y: number): void {
    this.pendingPlace = { x, y, kind };
  }
  /** A10 (touch): request a weapon cycle (+1 next / -1 prev) — same path as [Q]/[E]. */
  requestWeaponCycle(dir: number): void {
    this.pendingCycle = dir;
  }

  sample(): PlayerInput {
    const pointer = this.scene.input.activePointer;
    const world = this.scene.cameras.main.getWorldPoint(pointer.x * RES, pointer.y * RES); // pointer is in design units
    const slot = this.pendingSlot;
    const cycle = this.pendingCycle;
    const buy = this.pendingBuy;
    const perk = this.pendingPerk;
    const reroll = this.pendingReroll;
    const banish = this.pendingBanish;
    const ping = this.pendingPing ? { x: world.x, y: world.y } : null; // ping the current aim point
    const place = this.pendingPlace;
    const building = this.buildIndex >= 0;
    this.pendingSlot = -1;
    this.pendingCycle = 0;
    this.pendingBuy = -1;
    this.pendingPerk = -1;
    this.pendingReroll = false;
    this.pendingBanish = -1;
    this.pendingPing = false;
    this.pendingPlace = null;
    const reload = this.pendingReload;
    const dash = this.pendingDash;
    const use = this.pendingUse;
    const ability = this.pendingAbility;
    const throwAt = this.pendingThrow ? { x: world.x, y: world.y } : null;
    // #35 chat wheel open: the mouse points at a line (and never fires)
    const wheelOpen = !!this.wheel?.open;
    if (wheelOpen) this.wheel!.point(pointer.x - this.wheelCenter.x, pointer.y - this.wheelCenter.y);
    const chat = this.pendingChat;
    this.pendingChat = -1;
    this.pendingReload = this.pendingDash = this.pendingUse = this.pendingAbility = this.pendingThrow = false;
    return {
      moveX: (this.keys.D.isDown ? 1 : 0) - (this.keys.A.isDown ? 1 : 0),
      moveY: (this.keys.S.isDown ? 1 : 0) - (this.keys.W.isDown ? 1 : 0),
      aimWorldX: world.x,
      aimWorldY: world.y,
      fire: building || wheelOpen ? false : pointer.isDown, // building steals the left click for placement
      dash,
      sprint: this.keys.SHIFT.isDown,
      weaponSlot: slot,
      weaponCycle: cycle,
      buy,
      perk,
      reroll,
      banish,
      use,
      ability, // A9: pop Zed-Time (edge-triggered)
      ping,
      place,
      reload,
      throwAt,
      chat,
      viewTick: 0, // B10: GameScene stamps this on the guest before sendInput; 0 = live/host/solo (no lag comp)
    };
  }
}
