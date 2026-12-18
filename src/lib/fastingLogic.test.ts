import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateRecommendedRefeedHours,
  calculateSnakeJuiceRecipe,
  detectRedFlagSymptoms,
  formatDurationHms,
  getMetabolicStage,
} from './fastingLogic';

test('getMetabolicStage classifies key fasting thresholds accurately', () => {
  assert.equal(getMetabolicStage(0).id, 'blood_sugar');
  assert.equal(getMetabolicStage(11.9).id, 'blood_sugar');
  assert.equal(getMetabolicStage(12).id, 'glycogen');
  assert.equal(getMetabolicStage(24).id, 'ketosis');
  assert.equal(getMetabolicStage(48).id, 'autophagy');
  assert.equal(getMetabolicStage(72).id, 'deep_fast');
  assert.equal(getMetabolicStage(120).id, 'deep_fast');
});

test('formatDurationHms formats multi-day hours without wrapping at 24h', () => {
  assert.equal(formatDurationHms(0), '00:00:00');
  assert.equal(formatDurationHms((72 * 3600 + 5 * 60 + 9) * 1000), '72:05:09');
});

test('detectRedFlagSymptoms identifies emergency stop symptoms only', () => {
  assert.equal(detectRedFlagSymptoms(['headache', 'keto_breath', 'mental_clarity']).length, 0);
  const redFlags = detectRedFlagSymptoms(['dizziness', 'chest_pain', 'near_syncope']);
  assert.deepEqual(
    redFlags.map((r) => r.code),
    ['chest_pain', 'near_syncope'],
  );
});

test('calculateRecommendedRefeedHours scales refeed duration with fast length', () => {
  const short = calculateRecommendedRefeedHours(18);
  assert.equal(short.riskLevel, 'low');

  const seventyTwo = calculateRecommendedRefeedHours(72);
  assert.equal(seventyTwo.riskLevel, 'high');
  assert.equal(seventyTwo.minHours, 36);
  assert.equal(seventyTwo.idealHours, 72);
});

test('calculateSnakeJuiceRecipe scales linearly from 2L baseline', () => {
  const twoL = calculateSnakeJuiceRecipe(2);
  assert.equal(twoL.water_ml, 2000);
  assert.equal(twoL.pinkSalt_g, 2.5);
  assert.equal(twoL.potassiumChloride_g, 5);

  const oneL = calculateSnakeJuiceRecipe(1);
  assert.equal(oneL.water_ml, 1000);
  assert.equal(oneL.pinkSalt_g, 1.3);
  assert.equal(oneL.potassiumChloride_g, 2.5);
});
