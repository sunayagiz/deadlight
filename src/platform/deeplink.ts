import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

/** #35: the room code inside a deadlight://join?code=XXXX link (or null). */
export function joinCodeFrom(url: string | undefined | null): string | null {
  if (!url) return null;
  const m = /^deadlight:\/\/join\/?\?(?:.*&)?code=([A-Za-z0-9]{4})/.exec(url) ?? /^deadlight:\/\/join\/([A-Za-z0-9]{4})/.exec(url);
  return m ? m[1].toUpperCase() : null;
}

/** The code the app was cold-started with (native only; resolves null on the web). */
export async function appLaunchJoin(): Promise<string | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    const r = await App.getLaunchUrl();
    return joinCodeFrom(r?.url);
  } catch {
    return null;
  }
}

/** Links opened while the app runs: hand the code to the lobby if it's up. */
export function onAppJoin(cb: (code: string) => void): void {
  if (!Capacitor.isNativePlatform()) return;
  void App.addListener('appUrlOpen', (e) => {
    const code = joinCodeFrom(e.url);
    if (code) cb(code);
  });
}
