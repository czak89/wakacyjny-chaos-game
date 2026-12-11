import test from 'node:test';
import assert from 'node:assert/strict';
import { getShadowProfile, getSeagullShadowParams, type ShadowProfile } from './shadows';

function makeOut(): ShadowProfile {
  return {
    skewX: 0,
    scaleY: 0,
    alpha: 0,
    tintKey: 'cool',
    fillColor: '#132030',
    offsetX: 0,
    offsetY: 0,
  };
}

test('sunset shadows are significantly longer and warmer than sunny shadows', () => {
  const sunny = getShadowProfile('sunny', 'sunny', 1, makeOut());
  const sunset = getShadowProfile('sunset', 'sunset', 1, makeOut());

  assert.ok(sunset.skewX > sunny.skewX * 1.8, 'sunset skew should be dramatically longer');
  assert.ok(sunset.scaleY > sunny.scaleY, 'sunset shadow reach should be deeper');
  assert.equal(sunny.tintKey, 'cool');
  assert.equal(sunset.tintKey, 'warm');
});

test('fog and rain shadows are fainter and shorter than sunny shadows', () => {
  const sunny = getShadowProfile('sunny', 'sunny', 1, makeOut());
  const fog = getShadowProfile('fog', 'fog', 1, makeOut());
  const rain = getShadowProfile('rain', 'rain', 1, makeOut());

  assert.ok(fog.alpha < sunny.alpha * 0.5, 'fog shadow should be faint');
  assert.ok(fog.skewX < sunny.skewX * 0.5, 'fog shadow should be compact');
  assert.ok(rain.alpha < sunny.alpha, 'rain shadow should be dimmer than sunny');
});

test('getShadowProfile interpolates smoothly across weatherBlend', () => {
  const start = getShadowProfile('sunny', 'sunset', 0, makeOut());
  const mid = getShadowProfile('sunny', 'sunset', 0.5, makeOut());
  const end = getShadowProfile('sunny', 'sunset', 1, makeOut());

  assert.ok(mid.skewX > start.skewX && mid.skewX < end.skewX);
  assert.ok(mid.alpha > start.alpha && mid.alpha < end.alpha);
});

test('diving seagull shadow lowers altitude, shrinks width, and sharpens alpha near target', () => {
  const sunny = getShadowProfile('sunny', 'sunny', 1, makeOut());
  const highPatrol = getSeagullShadowParams('patrol', 120, 320, 'diver', sunny);
  const lowDive = getSeagullShadowParams('dive', 300, 320, 'diver', sunny);

  assert.ok(lowDive.altitude < highPatrol.altitude, 'diving gull should have lower altitude');
  assert.ok(lowDive.offsetY < highPatrol.offsetY, 'diving gull shadow should move closer under bird');
  assert.ok(lowDive.scaleX < highPatrol.scaleX, 'diving gull shadow should tighten');
  assert.ok(lowDive.alpha > highPatrol.alpha, 'diving gull shadow should sharpen in opacity');
});
