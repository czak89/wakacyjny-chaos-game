import {
  FOREST_LINE_Y,
  SEA_SHORELINE_Y,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  getWeatherConfig,
  lerpHexColor,
} from '../rules';
import type { SpriteAtlas } from '../sprites';
import type { WeatherConfig, WeatherKind } from '../types';

/** Extended static backdrop margin around the 960x600 world (covers ultrawide & integer-zoom framing). */
export const TERRAIN_EXT_X = 280;
export const TERRAIN_EXT_Y = 200;
export const TERRAIN_CACHE_W = WORLD_WIDTH + TERRAIN_EXT_X * 2;
export const TERRAIN_CACHE_H = WORLD_HEIGHT + TERRAIN_EXT_Y * 2;

export interface BeachDecorProp {
  x: number;
  y: number;
  kind: 'starfish' | 'shell';
}

export interface TowelProp {
  x: number;
  y: number;
  w: number;
  h: number;
  a: string;
  b: string;
}

export interface TerrainPropsConfig {
  beachDecor: readonly BeachDecorProp[];
  towels: readonly TowelProp[];
}

/**
 * Snaps a world coordinate to the master 2-world-px pixel-art grid so procedural
 * background geometry aligns with baked sprites without sub-pixel stair-stepping.
 */
export function snap2(value: number): number {
  return Math.round(value * 0.5) * 2;
}

/**
 * Lazily bakes and caches one static offscreen terrain canvas per WeatherKind.
 * Contains all non-animated ground elements (sea base bands, wet/dry sand, scallops,
 * dune ripples, starfish/shells, pine forest floor, grass border, wooden boardwalk,
 * and beach towels). During weather transitions, two cached layers crossfade via globalAlpha.
 */
export class StaticTerrainCache {
  private readonly caches: Partial<Record<WeatherKind, HTMLCanvasElement>> = {};
  private readonly atlas: SpriteAtlas;
  private readonly props: TerrainPropsConfig;

  constructor(atlas: SpriteAtlas, props: TerrainPropsConfig) {
    this.atlas = atlas;
    this.props = props;
  }

  public getCanvas(weather: WeatherKind): HTMLCanvasElement {
    const existing = this.caches[weather];
    if (existing) return existing;

    const canvas = document.createElement('canvas');
    canvas.width = TERRAIN_CACHE_W;
    canvas.height = TERRAIN_CACHE_H;
    const ctx = canvas.getContext('2d', { alpha: false })!;
    ctx.imageSmoothingEnabled = false;

    ctx.save();
    ctx.translate(TERRAIN_EXT_X, TERRAIN_EXT_Y);
    this.bakeStaticWeatherLayer(ctx, getWeatherConfig(weather));
    ctx.restore();

    this.caches[weather] = canvas;
    return canvas;
  }

  private bakeStaticWeatherLayer(ctx: CanvasRenderingContext2D, pal: WeatherConfig): void {
    const extX = TERRAIN_EXT_X;
    const extY = TERRAIN_EXT_Y;
    const totalW = TERRAIN_CACHE_W;

    // 1. Multi-tone Baltic Sea static depth bands
    ctx.fillStyle = pal.seaDeep;
    ctx.fillRect(-extX, -extY, totalW, SEA_SHORELINE_Y + extY - 46);

    const seaMid = lerpHexColor(pal.seaDeep, pal.seaShallow, 0.52);
    ctx.fillStyle = seaMid;
    ctx.fillRect(-extX, SEA_SHORELINE_Y - 54, totalW, 24);

    ctx.fillStyle = pal.seaShallow;
    ctx.fillRect(-extX, SEA_SHORELINE_Y - 32, totalW, 34);

    // 2. Wet Shoreline & Textured Golden Baltic Sand (2px-snapped)
    ctx.fillStyle = pal.sandWet;
    ctx.fillRect(-extX, SEA_SHORELINE_Y - 2, totalW, 26);

    ctx.fillStyle = pal.sandBase;
    ctx.fillRect(-extX, SEA_SHORELINE_Y + 22, totalW, FOREST_LINE_Y - SEA_SHORELINE_Y - 20);

    // Stepped wet-to-dry shoreline scallops
    const sandBlend = lerpHexColor(pal.sandWet, pal.sandBase, 0.5);
    for (let dx = -extX; dx < WORLD_WIDTH + extX; dx += 32) {
      const wave = snap2(Math.sin(dx * 0.03) * 3);
      ctx.fillStyle = sandBlend;
      ctx.fillRect(dx, SEA_SHORELINE_Y + 18 + wave, 22, 4);
      ctx.fillStyle = pal.sandBase;
      ctx.fillRect(dx + 4, SEA_SHORELINE_Y + 20 + wave, 14, 4);
    }

    // Subtle 16-bit sunlit sand dune ripples & warm speckles across beach & outer margins
    const sandLight = lerpHexColor(pal.sandBase, '#fffef9', 0.38);
    for (let sx = -extX + 20; sx < WORLD_WIDTH + extX - 20; sx += 64) {
      for (let sy = SEA_SHORELINE_Y + 38; sy < FOREST_LINE_Y - 16; sy += 46) {
        const jx = snap2((((sx + 512) * 17 + sy * 13) % 28) - 14);
        const jy = snap2((((sx + 512) * 7 + sy * 29) % 18) - 9);
        const px = snap2(sx + jx);
        const py = snap2(sy + jy);
        ctx.fillStyle = pal.sandSpeck;
        ctx.fillRect(px, py, 6, 4);
        ctx.fillStyle = sandLight;
        ctx.fillRect(px + 2, py - 2, 8, 2);
      }
    }

    // Starfish & seashells resting on the sand
    for (const d of this.props.beachDecor) {
      const sp = d.kind === 'starfish' ? this.atlas.starfish : this.atlas.shell;
      ctx.drawImage(sp, snap2(d.x), snap2(d.y));
    }

    // 3. Pine Forest Meadow Edge & Deep Pine Floor
    const grassHighlight = lerpHexColor(pal.grassEdge, '#d8f3dc', 0.32);
    ctx.fillStyle = pal.grassEdge;
    ctx.fillRect(-extX, FOREST_LINE_Y - 8, totalW, 16);
    ctx.fillStyle = pal.forestFloor;
    ctx.fillRect(-extX, FOREST_LINE_Y + 6, totalW, WORLD_HEIGHT - FOREST_LINE_Y + extY);

    // Layered 16-bit grass tufts along the forest border
    for (let gx = -extX; gx < WORLD_WIDTH + extX; gx += 24) {
      const gy = snap2(FOREST_LINE_Y - 12 + (((gx + 512) * 3) % 6));
      ctx.fillStyle = pal.forestFloor;
      ctx.fillRect(gx, gy + 4, 14, 4);
      ctx.fillStyle = pal.grassEdge;
      ctx.fillRect(gx, gy, 12, 6);
      ctx.fillStyle = grassHighlight;
      ctx.fillRect(gx + 2, gy - 2, 6, 2);
    }

    // Pine needle dither patches on the forest floor
    const forestDeep = lerpHexColor(pal.forestFloor, '#0b1c15', 0.42);
    ctx.fillStyle = forestDeep;
    for (let fx = -extX + 16; fx < WORLD_WIDTH + extX - 16; fx += 44) {
      for (let fy = FOREST_LINE_Y + 18; fy < WORLD_HEIGHT + extY - 12; fy += 34) {
        const ox = snap2(((fx + 512) * 11 + fy * 7) % 18);
        ctx.fillRect(snap2(fx + ox), snap2(fy), 8, 4);
        ctx.fillRect(snap2(fx + ox + 4), snap2(fy + 4), 6, 2);
      }
    }

    // 4. Shaded Wooden Boardwalk ("kładka do O.W. Rusałka") with bevels, grain & nails
    const bx = 458;
    ctx.fillStyle = 'rgba(19, 32, 48, 0.16)';
    ctx.fillRect(bx + 4, 148, 46, 250);

    for (let y = 148; y < 396; y += 16) {
      ctx.fillStyle = '#132030';
      ctx.fillRect(bx - 2, y - 2, 50, 14);
      ctx.fillStyle = '#cfa06b'; // Sunlit top bevel
      ctx.fillRect(bx, y, 46, 2);
      ctx.fillStyle = '#9c6638'; // Mid wood plank
      ctx.fillRect(bx, y + 2, 46, 8);
      ctx.fillStyle = '#613a1c'; // Bottom edge shadow
      ctx.fillRect(bx, y + 10, 46, 2);
      // Nail heads & wood grain
      ctx.fillStyle = '#475569';
      ctx.fillRect(bx + 4, y + 4, 2, 2);
      ctx.fillRect(bx + 40, y + 4, 2, 2);
      ctx.fillStyle = '#7c4c26';
      ctx.fillRect(bx + 14 + snap2((y * 3) % 14), y + 4, 8, 2);
    }

    // 5. Shaded Beach Towels resting flat on the sand
    for (const t of this.props.towels) {
      const tx = snap2(t.x);
      const ty = snap2(t.y);
      ctx.fillStyle = 'rgba(19, 32, 48, 0.16)';
      ctx.fillRect(tx + 2, ty + 2, t.w + 2, t.h + 2);
      ctx.fillStyle = '#132030';
      ctx.fillRect(tx - 2, ty - 2, t.w + 4, t.h + 4);
      ctx.fillStyle = t.a;
      ctx.fillRect(tx, ty, t.w, t.h);
      ctx.fillStyle = t.b;
      ctx.fillRect(tx + 6, ty, 6, t.h);
      ctx.fillRect(tx + 20, ty, 6, t.h);
      // Fabric highlight & bottom shade
      ctx.fillStyle = 'rgba(255, 254, 249, 0.35)';
      ctx.fillRect(tx, ty, t.w, 2);
      ctx.fillStyle = 'rgba(19, 32, 48, 0.2)';
      ctx.fillRect(tx, ty + t.h - 2, t.w, 2);
    }
  }
}

/**
 * Draws the cached static terrain layer, crossfading smoothly between previous and
 * current weather canvases during weather transitions.
 */
export function drawStaticTerrainCrossfade(
  ctx: CanvasRenderingContext2D,
  cache: StaticTerrainCache,
  prevWeather: WeatherKind,
  weather: WeatherKind,
  weatherBlend: number,
): void {
  if (weatherBlend >= 0.999 || prevWeather === weather) {
    ctx.drawImage(cache.getCanvas(weather), -TERRAIN_EXT_X, -TERRAIN_EXT_Y);
    return;
  }

  ctx.drawImage(cache.getCanvas(prevWeather), -TERRAIN_EXT_X, -TERRAIN_EXT_Y);
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, weatherBlend));
  ctx.drawImage(cache.getCanvas(weather), -TERRAIN_EXT_X, -TERRAIN_EXT_Y);
  ctx.restore();
}

export interface AnimatedSeaPalette {
  seaDeep: string;
  seaShallow: string;
  seaHighlight: string;
}

/**
 * Draws ONLY the per-frame animated water elements over the cached static terrain:
 * stepped wave edges, shimmering crests, sun/sunset diamond glints, two-tone seafoam lace,
 * and the bobbing Baltic buoy. All geometry snapped to the 2-world-px grid.
 */
export function drawAnimatedSeaAndShore(
  ctx: CanvasRenderingContext2D,
  pal: AnimatedSeaPalette,
  weather: WeatherKind,
  worldTime: number,
  seagullRaidActive: boolean,
): void {
  const extX = TERRAIN_EXT_X;
  const seaMid = lerpHexColor(pal.seaDeep, pal.seaShallow, 0.52);

  // Organic 16-bit stepped wave edge between deep & mid sea
  ctx.fillStyle = seaMid;
  for (let dx = -extX; dx < WORLD_WIDTH + extX; dx += 24) {
    const step = snap2(Math.sin(dx * 0.04 + worldTime * 1.4) * 3);
    ctx.fillRect(dx, SEA_SHORELINE_Y - 58 + step, 14, 4);
    ctx.fillRect(dx + 4, SEA_SHORELINE_Y - 60 + step, 6, 2);
  }

  // Organic 16-bit stepped wave edge between mid & shallow sea
  ctx.fillStyle = pal.seaShallow;
  for (let dx = -extX; dx < WORLD_WIDTH + extX; dx += 28) {
    const step = snap2(Math.cos(dx * 0.035 + worldTime * 1.8) * 3);
    ctx.fillRect(dx, SEA_SHORELINE_Y - 36 + step, 16, 4);
  }

  // Animated 16-bit wave crests & shimmering sun/sunset specular glints
  const waveShift = Math.sin(worldTime * 2.2) * 8;
  const showGlints = weather === 'sunny' || weather === 'sunset';
  const glintColor = weather === 'sunset' ? '#ffe0a3' : '#fffef9';

  for (let x = -extX; x < WORLD_WIDTH + extX; x += 48) {
    const yOff = snap2(Math.sin(worldTime * 2.5 + x * 0.03) * 4);
    ctx.fillStyle = pal.seaHighlight;
    ctx.fillRect(x, 34 + yOff, 24, 4);
    ctx.fillRect(x + 6, 32 + yOff, 10, 2);
    ctx.fillRect(x + 18, 64 - yOff, 22, 4);

    if (showGlints) {
      const glint = Math.sin(worldTime * 5.2 + x * 0.09);
      if (glint > 0.55) {
        ctx.fillStyle = glintColor;
        ctx.fillRect(x + 12, 48 + yOff, 6, 2);
        ctx.fillRect(x + 14, 46 + yOff, 2, 6);
      }
    }
  }

  // Two-tone 16-bit undulating seafoam edge (aqua under-shadow + crisp white crest)
  for (let x = -extX; x < WORLD_WIDTH + extX; x += 20) {
    const foamY = snap2(
      SEA_SHORELINE_Y - 4 + Math.sin(x * 0.05 + worldTime * 3.1) * 4 + waveShift * 0.25,
    );
    ctx.fillStyle = pal.seaHighlight;
    ctx.fillRect(x - 2, foamY + 4, 18, 4);
    ctx.fillStyle = '#fffef9';
    ctx.fillRect(x, foamY, 16, 4);
  }

  // 16-bit Shaded Baltic Buoy with water reflection ripple
  const buoyY = snap2(48 + Math.sin(worldTime * 3.2) * 3);
  ctx.fillStyle = pal.seaHighlight;
  ctx.fillRect(686, buoyY + 14, 24, 4);
  ctx.fillStyle = '#132030';
  ctx.fillRect(690, buoyY - 2, 16, 18);
  ctx.fillStyle = '#f25757';
  ctx.fillRect(692, buoyY, 12, 8);
  ctx.fillStyle = '#ffa69e';
  ctx.fillRect(694, buoyY + 2, 4, 4);
  ctx.fillStyle = '#fffef9';
  ctx.fillRect(692, buoyY + 8, 12, 6);
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(700, buoyY + 8, 4, 6);

  if (seagullRaidActive) {
    ctx.fillStyle = 'rgba(249, 115, 22, 0.14)';
    ctx.fillRect(-TERRAIN_EXT_X, -TERRAIN_EXT_Y, TERRAIN_CACHE_W, TERRAIN_CACHE_H);
  }
}

export const FOG_MASK_SCALE = 2;
/** Combined alpha of the 3 concentric fog rings (1 - 0.76 * 0.66 * 0.68). */
export const FOG_MASK_OUTER_ALPHA = 0.659;

/**
 * Builds a reusable offscreen stepped Baltic mist vignette mask (centered at 50%, 50%)
 * so fog rendering replaces expensive per-frame full-canvas evenodd paths with 1 blit.
 */
export function bakeFogVisibilityMask(): HTMLCanvasElement {
  // Compact 2-world-px resolution mask (upscaled 2x crisply -> 1280x880 coverage)
  const w = 640;
  const h = 440;
  const cx = w / 2;
  const cy = h / 2;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  const rings = [
    { r: 88, alpha: 0.24 },
    { r: 128, alpha: 0.34 },
    { r: 174, alpha: 0.32 },
  ];
  for (const ring of rings) {
    ctx.fillStyle = `rgba(194, 216, 224, ${ring.alpha})`;
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.arc(cx, cy, ring.r, 0, Math.PI * 2, true);
    ctx.fill('evenodd');
  }
  return canvas;
}

/**
 * Pre-bakes a unit-alpha peripheral red vignette once so low-HP pulse uses a single
 * cached drawImage with globalAlpha instead of per-frame createRadialGradient.
 */
export function bakeLowHpVignette(): HTMLCanvasElement {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, size * 0.32, half, half, size * 0.65);
  grad.addColorStop(0, 'rgba(220, 38, 38, 0)');
  grad.addColorStop(1, 'rgba(220, 38, 38, 1)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return canvas;
}
