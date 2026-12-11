import type { SeagullKind, WeatherKind } from '../types';

export type ShadowTintKey = 'cool' | 'warm';

export interface ShadowProfile {
  /** Horizontal shear ratio (dx per unit of sprite height). Positive casts shadow to the right. */
  skewX: number;
  /** Vertical compression ratio of silhouette height on the ground plane. */
  scaleY: number;
  /** Ground shadow opacity [0..1]. */
  alpha: number;
  /** Silhouette tint palette key ('cool' deep Baltic navy vs 'warm' sunset plum). */
  tintKey: ShadowTintKey;
  /** CSS fill color for directional procedural shadows (parawany, umbrellas, boardwalk). */
  fillColor: string;
  /** Subtle foot contact offset in world pixels. */
  offsetX: number;
  offsetY: number;
}

const WEATHER_SHADOW_PROFILES: Record<WeatherKind, ShadowProfile> = {
  sunny: {
    skewX: 0.42,
    scaleY: 0.34,
    alpha: 0.28,
    tintKey: 'cool',
    fillColor: '#132030',
    offsetX: 2,
    offsetY: 1,
  },
  sunset: {
    skewX: 0.96,
    scaleY: 0.46,
    alpha: 0.34,
    tintKey: 'warm',
    fillColor: '#2a1536',
    offsetX: 4,
    offsetY: 2,
  },
  fog: {
    skewX: 0.14,
    scaleY: 0.24,
    alpha: 0.11,
    tintKey: 'cool',
    fillColor: '#1b2d3e',
    offsetX: 1,
    offsetY: 1,
  },
  rain: {
    skewX: 0.22,
    scaleY: 0.27,
    alpha: 0.16,
    tintKey: 'cool',
    fillColor: '#132030',
    offsetX: 2,
    offsetY: 1,
  },
};

const TINT_HEX: Record<ShadowTintKey, string> = {
  cool: '#132030',
  warm: '#2a1536',
};

// Reusable output object to keep getShadowProfile zero-GC in the render loop
const sharedProfile: ShadowProfile = { ...WEATHER_SHADOW_PROFILES.sunny };

/**
 * Computes the blended global sun/shadow profile for the current weather transition.
 * Mutates and returns a reusable object by default to avoid per-frame allocations;
 * pass `out` if you need an isolated copy (e.g. in tests).
 */
export function getShadowProfile(
  prevWeather: WeatherKind,
  weather: WeatherKind,
  blend: number,
  out: ShadowProfile = sharedProfile,
): ShadowProfile {
  const a = WEATHER_SHADOW_PROFILES[prevWeather];
  const b = WEATHER_SHADOW_PROFILES[weather];
  const t = Math.max(0, Math.min(1, blend));

  out.skewX = a.skewX + (b.skewX - a.skewX) * t;
  out.scaleY = a.scaleY + (b.scaleY - a.scaleY) * t;
  out.alpha = a.alpha + (b.alpha - a.alpha) * t;
  out.offsetX = a.offsetX + (b.offsetX - a.offsetX) * t;
  out.offsetY = a.offsetY + (b.offsetY - a.offsetY) * t;
  out.tintKey = t >= 0.5 ? b.tintKey : a.tintKey;
  out.fillColor = TINT_HEX[out.tintKey];
  return out;
}

const silhouetteCache = new WeakMap<HTMLCanvasElement, Partial<Record<ShadowTintKey, HTMLCanvasElement>>>();

/**
 * Lazily bakes and caches a solid-tinted silhouette canvas from a sprite's alpha mask.
 * Baked at most once per (sprite, tintKey) pair; zero per-frame allocations.
 */
export function getSpriteSilhouette(
  sprite: HTMLCanvasElement,
  tintKey: ShadowTintKey,
): HTMLCanvasElement {
  let byTint = silhouetteCache.get(sprite);
  if (!byTint) {
    byTint = {};
    silhouetteCache.set(sprite, byTint);
  }
  const existing = byTint[tintKey];
  if (existing) return existing;

  const sil = document.createElement('canvas');
  sil.width = sprite.width;
  sil.height = sprite.height;
  const sctx = sil.getContext('2d')!;
  sctx.imageSmoothingEnabled = false;
  sctx.drawImage(sprite, 0, 0);
  sctx.globalCompositeOperation = 'source-in';
  sctx.fillStyle = TINT_HEX[tintKey];
  sctx.fillRect(0, 0, sil.width, sil.height);
  sctx.globalCompositeOperation = 'source-over';

  byTint[tintKey] = sil;
  return sil;
}

export interface SpriteShadowOptions {
  flipX?: boolean;
  scaleX?: number;
  /** Vertical elevation in world pixels above the ground contact point (e.g. bobbing/jumping). */
  altitude?: number;
  /** Multiplier on vertical projection length (e.g. shorter for low bushes, taller for pines). */
  lengthScale?: number;
  /** Enables directional skew (true on high/medium, false on low quality tier). */
  allowSkew?: boolean;
  /** Optional extra alpha multiplier (e.g. fading entities). */
  alphaMult?: number;
}

/**
 * Draws a grounded, sun-skewed pixel-art silhouette shadow anchored at (footX, footY).
 * Light comes from the upper-left (Baltic NW sun), casting silhouettes down-right so they
 * rest clearly on the sand and forest floor in front of every entity.
 */
export function drawSpriteSilhouetteShadow(
  ctx: CanvasRenderingContext2D,
  sprite: HTMLCanvasElement,
  footX: number,
  footY: number,
  profile: ShadowProfile,
  options: SpriteShadowOptions = {},
): void {
  const alphaMult = options.alphaMult ?? 1;
  const finalAlpha = profile.alpha * alphaMult;
  if (finalAlpha <= 0.01) return;

  const sil = getSpriteSilhouette(sprite, profile.tintKey);
  const allowSkew = options.allowSkew ?? true;
  const altitude = Math.max(0, options.altitude ?? 0);
  const lengthScale = options.lengthScale ?? 1;
  const flipX = options.flipX ? -1 : 1;
  const scaleX = options.scaleX ?? 1;

  // Higher altitude shifts the shadow along the sun vector and slightly softens/shrinks it
  const skew = allowSkew ? profile.skewX * lengthScale : 0;
  const sy = (allowSkew ? profile.scaleY : 0.22) * lengthScale;
  const altShiftX = altitude * (allowSkew ? profile.skewX * 0.7 : 0.15);
  const altShiftY = altitude * 0.25;
  const altScale = Math.max(0.65, 1 - altitude * 0.012);
  const altAlpha = finalAlpha * Math.max(0.55, 1 - altitude * 0.014);

  const anchorX = Math.round(footX + profile.offsetX + altShiftX);
  const anchorY = Math.round(footY + profile.offsetY + altShiftY);

  ctx.save();
  ctx.globalAlpha = altAlpha;
  ctx.translate(anchorX, anchorY);
  // Map sprite local (x, y) where y in [-h, 0] -> world (+x - skew*y, -sy*y)
  // Feet (y = 0) stay locked to (anchorX, anchorY); head (y = -h) projects down-right!
  ctx.transform(1, 0, -skew, -sy, 0, 0);
  ctx.scale(flipX * scaleX * altScale, altScale);
  ctx.drawImage(sil, -sil.width / 2, -sil.height);
  ctx.restore();
}

/**
 * Draws a directional cast parallelogram shadow for grounded rectangular structures
 * (Polish beach parawany, boardwalk hut sign posts, etc.).
 */
export function drawDirectionalRectShadow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  wallHeight: number,
  profile: ShadowProfile,
  allowSkew = true,
): void {
  if (profile.alpha <= 0.01) return;

  const baseY = Math.round(y + h);
  const dx = allowSkew ? Math.round(profile.skewX * wallHeight) : 2;
  const dy = Math.max(4, Math.round((allowSkew ? profile.scaleY : 0.22) * wallHeight));

  ctx.save();
  ctx.globalAlpha = profile.alpha;
  ctx.fillStyle = profile.fillColor;
  ctx.beginPath();
  ctx.moveTo(Math.round(x), baseY);
  ctx.lineTo(Math.round(x + w), baseY);
  ctx.lineTo(Math.round(x + w + dx), baseY + dy);
  ctx.lineTo(Math.round(x + dx), baseY + dy);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Draws a directional cast shadow for a beach umbrella canopy & pole.
 */
export function drawDirectionalUmbrellaShadow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  poleHeight: number,
  profile: ShadowProfile,
  allowSkew = true,
): void {
  if (profile.alpha <= 0.01) return;

  const dx = allowSkew ? Math.round(profile.skewX * poleHeight) : 4;
  const dy = Math.max(5, Math.round((allowSkew ? profile.scaleY : 0.25) * poleHeight));

  ctx.save();
  ctx.globalAlpha = profile.alpha;
  ctx.fillStyle = profile.fillColor;

  // Pole shadow connecting stand base to cast canopy shadow
  if (allowSkew && dx > 4) {
    ctx.strokeStyle = profile.fillColor;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(Math.round(x), Math.round(y + 4));
    ctx.lineTo(Math.round(x + dx), Math.round(y + dy));
    ctx.stroke();
  }

  // Elliptical canopy shadow stretched slightly along sun angle
  const rx = Math.round(radius * (allowSkew ? 1 + profile.skewX * 0.16 : 0.96));
  const ry = Math.round(radius * (allowSkew ? 0.72 + profile.scaleY * 0.18 : 0.72));
  ctx.beginPath();
  ctx.ellipse(Math.round(x + dx), Math.round(y + dy), rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export interface SeagullShadowParams {
  altitude: number;
  offsetX: number;
  offsetY: number;
  scaleX: number;
  scaleY: number;
  alpha: number;
}

/**
 * Computes altitude-aware shadow parameters for airborne seagulls.
 * As a seagull dives toward the beach, its altitude drops: the shadow moves closer
 * under the bird, shrinks tighter, and sharpens in opacity for clear combat telegraphing.
 */
export function getSeagullShadowParams(
  state: 'patrol' | 'telegraph' | 'dive' | 'recover' | 'leave',
  y: number,
  targetY: number,
  kind: SeagullKind,
  profile: ShadowProfile,
): SeagullShadowParams {
  const baseHighAlt = kind === 'queen' ? 46 : 36;
  let altitude = baseHighAlt;

  if (state === 'telegraph') {
    altitude = 32;
  } else if (state === 'dive') {
    const distToTarget = Math.max(0, targetY - y);
    const proximity = Math.max(0, Math.min(1, 1 - distToTarget / 180));
    altitude = Math.max(8, 30 - proximity * 21);
  } else if (state === 'recover') {
    altitude = 26;
  }

  // Normalized height [0 = low/close to sand, 1 = cruising high]
  const heightNorm = Math.max(0, Math.min(1, (altitude - 8) / 38));
  const queenBoost = kind === 'queen' ? 1.18 : 1;

  // Lower altitude -> tighter, sharper, darker shadow; higher altitude -> wider, softer, offset farther
  const scaleX = (0.72 + heightNorm * 0.22) * queenBoost;
  const scaleY = (0.36 - heightNorm * 0.1) * queenBoost;
  const alpha = Math.min(0.42, profile.alpha * (1.28 - heightNorm * 0.42));
  const offsetX = Math.round(profile.skewX * altitude * 0.42);
  const offsetY = Math.round(altitude);

  return {
    altitude,
    offsetX,
    offsetY,
    scaleX,
    scaleY,
    alpha,
  };
}
