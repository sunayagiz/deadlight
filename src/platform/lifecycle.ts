import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';

/**
 * Fires `cb` when the app/page goes to the background: an incoming call, the home
 * gesture, the app switcher, or a hidden browser tab. Uses the page's
 * visibilitychange everywhere and, in the native iOS shell, Capacitor's
 * appStateChange as well (WKWebView can be suspended before the page sees it).
 * Returns an unsubscribe function. Safe to call on desktop web (visibilitychange only).
 */
export function onAppHidden(cb: () => void): () => void {
  const vis = (): void => {
    if (document.visibilityState === 'hidden') cb();
  };
  document.addEventListener('visibilitychange', vis);
  let handle: { remove: () => Promise<void> } | undefined;
  let disposed = false;
  if (Capacitor.isNativePlatform()) {
    void App.addListener('appStateChange', (s) => {
      if (!s.isActive) cb();
    }).then((h) => {
      if (disposed) void h.remove();
      else handle = h;
    });
  }
  return () => {
    disposed = true;
    document.removeEventListener('visibilitychange', vis);
    void handle?.remove();
  };
}
