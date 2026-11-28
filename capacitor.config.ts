import type { CapacitorConfig } from '@capacitor/cli';

// Native iOS shell around the Vite build (see docs/specs/ios-mobile.md).
// The web build in dist/ stays the single source of truth — desktop web is unaffected.
const config: CapacitorConfig = {
  appId: 'com.ogg.deadlight',
  appName: 'Deadlight',
  webDir: 'dist',
  backgroundColor: '#0a0a0f',
  ios: {
    contentInset: 'never', // the game handles safe areas itself (env(safe-area-inset-*))
    scrollEnabled: false, // no rubber-band bounce under the canvas
    allowsLinkPreview: false, // no long-press link previews
    preferredContentMode: 'mobile',
  },
  plugins: {
    // Built-in Capacitor 8 plugin: hides the status bar AND auto-hides the home indicator.
    SystemBars: {
      hidden: true,
      style: 'DARK',
    },
    SplashScreen: {
      launchShowDuration: 600,
      launchAutoHide: true,
      backgroundColor: '#0a0a0f',
      showSpinner: false,
    },
  },
};

export default config;
