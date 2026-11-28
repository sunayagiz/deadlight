import { describe, it, expect } from 'vitest';
import { CAM_MIN_VIEW_H, CAM_MIN_VIEW_W, LEAD_X, LEAD_Y, baseZoom, cursorLead, leadVector, situationZoom, smoothK } from '../../src/game/camera';

describe('camera framing', () => {
  it('phone, desktop and tablet all frame at least 1067×600 world px (zoom 0.9)', () => {
    for (const [w, h] of [[1173, 540], [960, 540], [960, 720]]) {
      const z = baseZoom(w, h);
      expect(z).toBeCloseTo(0.9, 2);
      expect(w / z).toBeGreaterThanOrEqual(CAM_MIN_VIEW_W - 0.5);
      expect(h / z).toBeGreaterThanOrEqual(CAM_MIN_VIEW_H - 0.5);
    }
  });

  it('smoothing is frame-rate independent', () => {
    // two 120 Hz steps land where one 60 Hz step does
    const one = smoothK(1 / 60, 0.1);
    const half = smoothK(1 / 120, 0.1);
    expect(1 - (1 - half) * (1 - half)).toBeCloseTo(one, 10);
  });

  it('the lead follows the aim and scales with intent', () => {
    expect(leadVector(0, 1)).toEqual({ x: LEAD_X, y: 0 });
    expect(leadVector(Math.PI / 2, 0.5).y).toBeCloseTo(LEAD_Y / 2);
    expect(leadVector(1, 0)).toEqual({ x: 0, y: 0 });
  });

  it('the cursor lead is clamped into the ellipse', () => {
    const far = cursorLead(5000, 0);
    expect(far.x).toBeCloseTo(LEAD_X);
    const near = cursorLead(100, 50);
    expect(near).toEqual({ x: 30, y: 15 });
  });

  it('bosses pull out further than hounds; calm play stays at base', () => {
    expect(situationZoom(true, true)).toBeLessThan(situationZoom(false, true));
    expect(situationZoom(false, true)).toBeLessThan(1);
    expect(situationZoom(false, false)).toBe(1);
  });
});
