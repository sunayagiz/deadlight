/**
 * #45 the end-of-run share card: a 1080×1350 PNG made from the last frame of the run
 * (the world only — the HUD is hidden for that one capture) with the run's numbers on
 * it, ready for WhatsApp / Instagram. Pure canvas 2D; the share itself is platform code.
 */
export interface CardInfo {
  head: string; // YOU DIED / YOU MADE IT OUT …
  won: boolean;
  wave: number;
  kills: number;
  secs: number;
  map: string;
  diff: string;
  coop: boolean;
  cause?: string; // "A RUNNER in THE TICKET HALL"
  level: number;
  title: string;
  seed?: string;
  score?: number;
  font: string;
}

export const CARD_W = 1080;
export const CARD_H = 1350;

/** One line of the stats row: "WAVE 12 · 154 KILLS · 14:32". */
export function cardStats(i: Pick<CardInfo, 'wave' | 'kills' | 'secs'>): string {
  const mm = Math.floor(i.secs / 60);
  const ss = String(Math.floor(i.secs % 60)).padStart(2, '0');
  return `WAVE ${i.wave}  ·  ${i.kills} KILLS  ·  ${mm}:${ss}`;
}

/** Draw the card; `shot` is the world frame (any size — it is cropped to fill the top). */
export function drawCard(shot: CanvasImageSource & { width: number; height: number }, i: CardInfo): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = CARD_W;
  c.height = CARD_H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#050608';
  g.fillRect(0, 0, CARD_W, CARD_H);
  // the last frame, cropped to cover the top 900 px
  const topH = 900;
  const s = Math.max(CARD_W / shot.width, topH / shot.height);
  const w = shot.width * s;
  const h = shot.height * s;
  // the game is lit for a dark room; a posted picture needs a little more light
  g.filter = 'brightness(1.35) contrast(1.06) saturate(1.08)';
  g.drawImage(shot, (CARD_W - w) / 2, (topH - h) / 2, w, h);
  g.filter = 'none';
  // fade it into the black panel
  const fade = g.createLinearGradient(0, topH - 380, 0, topH + 10);
  fade.addColorStop(0, 'rgba(5,6,8,0)');
  fade.addColorStop(1, 'rgba(5,6,8,1)');
  g.fillStyle = fade;
  g.fillRect(0, topH - 380, CARD_W, 400);
  const top = g.createLinearGradient(0, 0, 0, 190);
  top.addColorStop(0, 'rgba(5,6,8,0.85)');
  top.addColorStop(1, 'rgba(5,6,8,0)');
  g.fillStyle = top;
  g.fillRect(0, 0, CARD_W, 190);
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  const text = (t: string, y: number, size: number, color: string, spacing = 0): void => {
    g.font = `700 ${size}px ${i.font}`;
    g.fillStyle = color;
    (g as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${spacing}px`;
    g.fillText(t, CARD_W / 2, y);
  };
  // the mark + the name
  text('\u2620\uFE0E', 112, 84, '#e8e2d6'); // the skull, text-style (never the colour emoji)
  text('DEADLIGHT', 168, 46, '#e8e2d6', 14);
  // the verdict and the numbers
  text(i.head, 820, i.head.length > 12 ? 84 : 112, i.won ? '#7dffa0' : '#e03c3c', 8);
  text(cardStats(i), 935, 50, '#f3eee6', 3);
  const where = `${i.map}  ·  ${i.diff}${i.coop ? '  ·  CO-OP' : ''}`;
  text(where, 1000, 34, '#ffc46a', 4);
  if (!i.won && i.cause) text(`GOT BY ${i.cause}`, 1062, 32, '#c9ccd4', 2);
  text(`LV ${i.level}  ·  ${i.title.toUpperCase()}`, 1150, 30, '#8f99a8', 4);
  if (i.seed) text(`SEED ${i.seed}${i.score !== undefined ? `  ·  SCORE ${i.score}` : ''}  —  BEAT IT`, 1218, 30, '#8affbf', 2);
  // a thin rule + footer
  g.fillStyle = 'rgba(255,196,106,0.5)';
  g.fillRect(CARD_W / 2 - 160, 1270, 320, 2);
  text('CO-OP ZOMBIE SURVIVAL', 1318, 24, '#5d6676', 6);
  return c;
}

/** PNG bytes of a canvas, as base64 (no data: prefix) — what the native share wants. */
export function canvasBase64(c: HTMLCanvasElement): string {
  return c.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
}
