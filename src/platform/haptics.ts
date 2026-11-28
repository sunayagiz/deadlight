import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

/**
 * Game haptics (Taptic Engine) — render-layer feedback only, never touches the sim.
 * A no-op everywhere except the native iOS/Android shell, so desktop/mobile web are
 * unaffected. Rate-limited so a minigun can't buzz the phone into mush.
 */
export type HapticKind = 'tick' | 'light' | 'medium' | 'heavy' | 'warn' | 'success' | 'error';

/** Minimum gap (ms) between two buzzes of a kind; stronger kinds also block weaker ones briefly. */
const GAP: Record<HapticKind, number> = { tick: 90, light: 60, medium: 90, heavy: 140, warn: 400, success: 400, error: 400 };
const RANK: Record<HapticKind, number> = { tick: 0, light: 1, medium: 2, heavy: 3, warn: 3, success: 3, error: 4 };

/** Pure rate-limiter (exported for tests): may `kind` fire at time `now` (ms)? */
export class HapticGate {
  private last: Partial<Record<HapticKind, number>> = {};
  private lastStrongAt = -Infinity;
  private lastStrongRank = -1;

  allow(kind: HapticKind, now: number): boolean {
    const prev = this.last[kind] ?? -Infinity;
    if (now - prev < GAP[kind]) return false;
    // a weaker buzz right after a stronger one would just muddy it — swallow it
    if (RANK[kind] < this.lastStrongRank && now - this.lastStrongAt < 80) return false;
    this.last[kind] = now;
    if (RANK[kind] >= 2) {
      this.lastStrongAt = now;
      this.lastStrongRank = RANK[kind];
    }
    return true;
  }
}

const native = Capacitor.isNativePlatform();
const gate = new HapticGate();
let enabled = true;

/** Respect the player's setting (Settings → Haptics). */
export function setHapticsEnabled(on: boolean): void {
  enabled = on;
}

/** True when buzzing can actually happen on this device (native shell). */
export function hapticsAvailable(): boolean {
  return native;
}

export function haptic(kind: HapticKind): void {
  if (!native || !enabled) return;
  if (!gate.allow(kind, performance.now())) return;
  switch (kind) {
    case 'tick':
      void Haptics.selectionChanged().catch(() => {});
      break;
    case 'light':
      void Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
      break;
    case 'medium':
      void Haptics.impact({ style: ImpactStyle.Medium }).catch(() => {});
      break;
    case 'heavy':
      void Haptics.impact({ style: ImpactStyle.Heavy }).catch(() => {});
      break;
    case 'warn':
      void Haptics.notification({ type: NotificationType.Warning }).catch(() => {});
      break;
    case 'success':
      void Haptics.notification({ type: NotificationType.Success }).catch(() => {});
      break;
    case 'error':
      void Haptics.notification({ type: NotificationType.Error }).catch(() => {});
      break;
  }
}
