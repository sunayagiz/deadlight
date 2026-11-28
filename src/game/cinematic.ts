import Phaser from 'phaser';

/**
 * Cinematic post-process for the WORLD camera only (the HUD camera stays clean).
 * One cheap full-screen pass:
 *  - colour grade: cool teal shadows / warm highlights (flashlight + fire read warm,
 *    the dark reads cold) with a gentle S-curve for depth;
 *  - soft oval vignette that pulls the eye to the lit centre;
 *  - fine animated film grain (breaks up flat dark gradients / banding);
 *  - a whisper of chromatic aberration toward the screen edges.
 * WebGL only — on the Canvas renderer the game simply runs without it.
 */
const FRAG = `
#define SHADER_NAME DEADLIGHT_CINEMATIC_FS
precision mediump float;
uniform sampler2D uMainSampler;
uniform vec2 uResolution;
uniform float uTime;
uniform float uGrain;
varying vec2 outTexCoord;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec2 uv = outTexCoord;
  vec2 c = uv - 0.5;
  float r2 = dot(c, c);

  // chromatic aberration: zero in the centre, ~2px at the corners
  vec2 off = c * r2 * 0.010;
  vec3 col;
  col.r = texture2D(uMainSampler, uv + off).r;
  col.g = texture2D(uMainSampler, uv).g;
  col.b = texture2D(uMainSampler, uv - off).b;

  // grade: teal shadows -> warm highlights, keyed on luminance
  float l = dot(col, vec3(0.299, 0.587, 0.114));
  vec3 shadowTint = vec3(0.82, 0.96, 1.16);
  vec3 highTint = vec3(1.18, 1.02, 0.80);
  col *= mix(shadowTint, highTint, smoothstep(0.03, 0.32, l));
  // gentle S-curve (keeps blacks deep, lifts the lit floor a touch)
  col = clamp(col, 0.0, 1.0);
  col = mix(col, col * col * (3.0 - 2.0 * col), 0.35);

  // oval vignette (wider than tall, like a lens on a 19.5:9 screen)
  vec2 vc = c * vec2(1.0, 1.25);
  float vig = smoothstep(0.62, 0.18, dot(vc, vc) * 1.9);
  col *= mix(0.62, 1.0, vig);

  // film grain, animated, strongest in the mid-tones
  float g = hash(uv * uResolution + fract(uTime * 7.3) * 113.0) - 0.5;
  col += g * uGrain * (0.6 + 0.4 * (1.0 - abs(l - 0.35) * 2.0));

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

export class CinematicFX extends Phaser.Renderer.WebGL.Pipelines.PostFXPipeline {
  static readonly KEY = 'DeadlightCinematic';
  grain = 0.05;

  constructor(game: Phaser.Game) {
    super({ game, name: CinematicFX.KEY, fragShader: FRAG });
  }

  onPreRender(): void {
    this.set1f('uTime', this.game.loop.time / 1000);
    this.set1f('uGrain', this.grain);
    this.set2f('uResolution', this.renderer.width, this.renderer.height);
  }
}
