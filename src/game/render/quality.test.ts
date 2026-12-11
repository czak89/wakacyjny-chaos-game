import test from 'node:test';
import assert from 'node:assert/strict';
import {
  QualityMonitor,
  getQualityFeatures,
  parseQualityParam,
  parseScaleModeParam,
  stepDownQuality,
} from './quality';

test('quality tier parsing and feature gates behave consistently', () => {
  assert.equal(parseQualityParam('high'), 'high');
  assert.equal(parseQualityParam('medium'), 'medium');
  assert.equal(parseQualityParam('low'), 'low');
  assert.equal(parseQualityParam('ultra'), null);

  assert.equal(parseScaleModeParam('sharp'), 'sharp');
  assert.equal(parseScaleModeParam('integer'), 'integer');
  assert.equal(parseScaleModeParam('direct'), 'direct');
  assert.equal(parseScaleModeParam('other'), null);

  assert.equal(stepDownQuality('high'), 'medium');
  assert.equal(stepDownQuality('medium'), 'low');
  assert.equal(stepDownQuality('low'), 'low');

  const high = getQualityFeatures('high');
  const med = getQualityFeatures('medium');
  const low = getQualityFeatures('low');

  assert.equal(high.sharpBilinearUpscale, true);
  assert.equal(high.waterReflections, true);
  assert.equal(med.waterReflections, false);
  assert.equal(low.sharpBilinearUpscale, false);
  assert.equal(low.staticTerrainCache, true);
  assert.equal(low.ySorting, true);
  assert.ok(high.maxParticles > med.maxParticles);
  assert.ok(med.maxParticles > low.maxParticles);
});

test('QualityMonitor auto-downgrades after 120 consecutive frames above 20 ms unless locked', () => {
  const monitor = new QualityMonitor({
    initialTier: 'high',
    lockedByOverride: false,
    windowSize: 30,
    downgradeThresholdMs: 20,
    downgradeConsecutiveFrames: 120,
  });

  // Warm up 29 frames (still below window minimum)
  for (let i = 0; i < 29; i++) {
    assert.equal(monitor.recordFrame(12, 24), false);
  }
  assert.equal(monitor.getTier(), 'high');

  // 119 slow frames should not downgrade yet
  for (let i = 0; i < 119; i++) {
    assert.equal(monitor.recordFrame(12, 24), false);
  }
  assert.equal(monitor.getTier(), 'high');

  // 120th slow frame downgrades high -> medium
  assert.equal(monitor.recordFrame(12, 24), true);
  assert.equal(monitor.getTier(), 'medium');
  assert.ok(Math.abs(monitor.getAvgRenderMs() - 12) < 0.01);
  assert.ok(Math.abs(monitor.getAvgFrameMs() - 24) < 0.01);

  // Override-locked monitor never downgrades
  const locked = new QualityMonitor({
    initialTier: 'high',
    lockedByOverride: true,
    windowSize: 30,
    downgradeThresholdMs: 20,
    downgradeConsecutiveFrames: 120,
  });
  for (let i = 0; i < 200; i++) {
    assert.equal(locked.recordFrame(18, 30), false);
  }
  assert.equal(locked.getTier(), 'high');
});
