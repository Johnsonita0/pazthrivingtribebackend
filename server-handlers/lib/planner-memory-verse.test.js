import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parsePlannerMemoryVerseYear,
  plannerMemoryVerseKey,
  validatePlannerMemoryVerse,
} from './planner-memory-verse.js';

test('accepts only four-digit planner years in the supported range', () => {
  assert.equal(parsePlannerMemoryVerseYear('2026'), 2026);
  assert.equal(parsePlannerMemoryVerseYear('1899'), null);
  assert.equal(parsePlannerMemoryVerseYear('2101'), null);
  assert.equal(parsePlannerMemoryVerseYear('2026/../other'), null);
  assert.equal(plannerMemoryVerseKey(2026), 'planner-memory-verses/2026.json');
});

test('requires a bounded Bible reference and verse text', () => {
  assert.deepEqual(
    validatePlannerMemoryVerse({ reference: 'Psalm 23:1', text: 'The Lord is my shepherd.' }),
    { ok: true, verse: { reference: 'Psalm 23:1', text: 'The Lord is my shepherd.' } },
  );
  assert.equal(validatePlannerMemoryVerse({ reference: '', text: 'Verse' }).ok, false);
  assert.equal(validatePlannerMemoryVerse({ reference: 'John 3:16', text: ' ' }).ok, false);
  assert.equal(validatePlannerMemoryVerse({ reference: 'x'.repeat(161), text: 'Verse' }).ok, false);
  assert.equal(validatePlannerMemoryVerse({ reference: 'John 3:16', text: 'x'.repeat(3001) }).ok, false);
});
