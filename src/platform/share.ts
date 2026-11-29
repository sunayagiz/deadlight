import { Capacitor } from '@capacitor/core';

/**
 * #45 share a PNG (the end-of-run card). In the native app: write it to the cache and
 * open the iOS share sheet (Capacitor Share — WKWebView's Web Share can't carry files
 * reliably). On the web: Web Share with the file when the browser can, else a download.
 * Web Share needs the user's tap, so the blob is made ahead of time and passed in ready.
 */
export type ShareOutcome = 'shared' | 'saved' | 'cancelled' | 'failed';

export async function shareImage(blob: Blob, base64: string, name: string, text: string): Promise<ShareOutcome> {
  try {
    if (Capacitor.isNativePlatform()) {
      const [{ Filesystem, Directory }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
      const res = await Filesystem.writeFile({ path: name, data: base64, directory: Directory.Cache });
      await Share.share({ title: 'Deadlight', text, files: [res.uri], dialogTitle: 'Share your run' });
      return 'shared';
    }
    const file = new File([blob], name, { type: 'image/png' });
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (nav.share && nav.canShare?.({ files: [file] })) {
      await nav.share({ files: [file], title: 'Deadlight', text });
      return 'shared';
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    return 'saved';
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if ((e as Error)?.name === 'AbortError' || /cancel/i.test(msg)) return 'cancelled';
    return 'failed';
  }
}
