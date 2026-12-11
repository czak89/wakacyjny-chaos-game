export type QualityTier = 'high' | 'medium' | 'low';

export type ScaleMode = 'sharp' | 'integer' | 'direct';

export interface QualityFeatures {
  tier: QualityTier;
  sharpBilinearUpscale: boolean;
  silhouetteShadows: boolean;
  shadowSkew: boolean;
  ySorting: boolean;
  staticTerrainCache: boolean;
  maxParticles: number;
  cloudShadows: boolean;
  waterReflections: boolean;
  godRays: boolean;
  postFxAllowed: boolean;
}

const QUALITY_FEATURES: Record<QualityTier, QualityFeatures> = {
  high: {
    tier: 'high',
    sharpBilinearUpscale: true,
    silhouetteShadows: true,
    shadowSkew: true,
    ySorting: true,
    staticTerrainCache: true,
    maxParticles: 600,
    cloudShadows: true,
    waterReflections: true,
    godRays: true,
    postFxAllowed: true,
  },
  medium: {
    tier: 'medium',
    sharpBilinearUpscale: true,
    silhouetteShadows: true,
    shadowSkew: true,
    ySorting: true,
    staticTerrainCache: true,
    maxParticles: 320,
    cloudShadows: true,
    waterReflections: false,
    godRays: true,
    postFxAllowed: true,
  },
  low: {
    tier: 'low',
    sharpBilinearUpscale: false,
    silhouetteShadows: true,
    shadowSkew: false,
    ySorting: true,
    staticTerrainCache: true,
    maxParticles: 160,
    cloudShadows: false,
    waterReflections: false,
    godRays: false,
    postFxAllowed: false,
  },
};

export function getQualityFeatures(tier: QualityTier): QualityFeatures {
  return QUALITY_FEATURES[tier];
}

export function parseQualityParam(raw: string | null): QualityTier | null {
  if (raw === 'high' || raw === 'medium' || raw === 'low') {
    return raw;
  }
  return null;
}

export function parseScaleModeParam(raw: string | null): ScaleMode | null {
  if (raw === 'sharp' || raw === 'integer' || raw === 'direct') {
    return raw;
  }
  return null;
}

export function stepDownQuality(tier: QualityTier): QualityTier {
  if (tier === 'high') return 'medium';
  if (tier === 'medium') return 'low';
  return 'low';
}

export function detectReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export interface PerfTelemetry {
  fps: number;
  avgRenderMs: number;
  avgFrameMs: number;
  maxRenderMs: number;
  activeParticles: number;
  tier: QualityTier;
  scaleMode: ScaleMode;
  reducedMotion: boolean;
}

/**
 * Tracks rolling frame & render times with zero per-frame allocations
 * and triggers an automatic quality downgrade when rolling average
 * frame time exceeds 20 ms for 120 consecutive frames.
 */
export class QualityMonitor {
  private readonly windowSize: number;
  private readonly downgradeThresholdMs: number;
  private readonly downgradeConsecutiveFrames: number;
  private readonly renderSamples: Float64Array;
  private readonly frameSamples: Float64Array;
  private sampleIndex = 0;
  private sampleCount = 0;
  private renderSum = 0;
  private frameSum = 0;
  private slowStreak = 0;
  private tier: QualityTier;
  private lockedByOverride: boolean;

  constructor(options: {
    initialTier?: QualityTier;
    lockedByOverride?: boolean;
    windowSize?: number;
    downgradeThresholdMs?: number;
    downgradeConsecutiveFrames?: number;
  } = {}) {
    this.tier = options.initialTier ?? 'high';
    this.lockedByOverride = options.lockedByOverride ?? false;
    this.windowSize = options.windowSize ?? 60;
    this.downgradeThresholdMs = options.downgradeThresholdMs ?? 20;
    this.downgradeConsecutiveFrames = options.downgradeConsecutiveFrames ?? 120;
    this.renderSamples = new Float64Array(this.windowSize);
    this.frameSamples = new Float64Array(this.windowSize);
  }

  public getTier(): QualityTier {
    return this.tier;
  }

  public setTier(next: QualityTier, lockOverride = false): void {
    this.tier = next;
    if (lockOverride) {
      this.lockedByOverride = true;
    }
    this.slowStreak = 0;
  }

  /**
   * Records one frame's render duration (ms) and total frame interval (ms).
   * Returns true if an automatic quality downgrade occurred.
   */
  public recordFrame(renderMs: number, frameMs: number): boolean {
    const safeRender = Math.max(0, Math.min(250, renderMs));
    const safeFrame = Math.max(1, Math.min(250, frameMs));

    if (this.sampleCount < this.windowSize) {
      this.renderSamples[this.sampleIndex] = safeRender;
      this.frameSamples[this.sampleIndex] = safeFrame;
      this.renderSum += safeRender;
      this.frameSum += safeFrame;
      this.sampleCount += 1;
    } else {
      this.renderSum -= this.renderSamples[this.sampleIndex];
      this.frameSum -= this.frameSamples[this.sampleIndex];
      this.renderSamples[this.sampleIndex] = safeRender;
      this.frameSamples[this.sampleIndex] = safeFrame;
      this.renderSum += safeRender;
      this.frameSum += safeFrame;
    }
    this.sampleIndex = (this.sampleIndex + 1) % this.windowSize;

    const avgFrame = this.getAvgFrameMs();
    if (!this.lockedByOverride && this.sampleCount >= Math.min(30, this.windowSize)) {
      if (avgFrame > this.downgradeThresholdMs && this.tier !== 'low') {
        this.slowStreak += 1;
        if (this.slowStreak >= this.downgradeConsecutiveFrames) {
          this.tier = stepDownQuality(this.tier);
          this.slowStreak = 0;
          return true;
        }
      } else {
        this.slowStreak = Math.max(0, this.slowStreak - 2);
      }
    }
    return false;
  }

  public getAvgRenderMs(): number {
    return this.sampleCount > 0 ? this.renderSum / this.sampleCount : 0;
  }

  public getAvgFrameMs(): number {
    return this.sampleCount > 0 ? this.frameSum / this.sampleCount : 16.67;
  }

  public getMaxRenderMs(): number {
    let max = 0;
    for (let i = 0; i < this.sampleCount; i++) {
      if (this.renderSamples[i] > max) max = this.renderSamples[i];
    }
    return max;
  }

  public getFps(): number {
    const avgFrame = this.getAvgFrameMs();
    return avgFrame > 0 ? 1000 / avgFrame : 60;
  }
}
