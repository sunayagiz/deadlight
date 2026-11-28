/**
 * HUD/canvas font. Menlo ships on macOS AND iOS; WKWebView's canvas otherwise maps a bare
 * 'monospace' to thin Courier on iPhone. Elsewhere (Windows/Linux) it falls back to the
 * platform monospace, exactly as before.
 */
export const MONO = 'Menlo, monospace';
