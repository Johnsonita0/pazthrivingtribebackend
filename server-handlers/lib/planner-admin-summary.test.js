import assert from 'node:assert/strict';
import test from 'node:test';
import { summarizePlannerAdminRecord } from './planner-admin-summary.js';

test('summarizes planner progress without returning private reflections or signatures', () => {
  const summary = summarizePlannerAdminRecord({
    name: 'A planner user',
    gender: 'woman',
    theme: 'Steady growth',
    review: ['A private reflection'],
    signature: 'data:image/png;base64,private-signature',
    goals: [
      { goal: 'A private goal', action: 'A private action' },
      { goal: 'Another goal', action: '' },
    ],
    declarationAgreed: true,
  });

  assert.deepEqual(summary.profile, { name: 'A planner user', gender: 'female', theme: 'Steady growth' });
  assert.equal(summary.progress.goalsNamed, 2);
  assert.equal(summary.progress.goalsActionable, 1);
  assert.equal(summary.progress.year.total, 28);
  assert.equal(Object.hasOwn(summary, 'signature'), false);
  assert.equal(Object.hasOwn(summary, 'review'), false);
  assert.equal(Object.hasOwn(summary, 'goals'), false);
  assert.equal(JSON.stringify(summary).includes('A private reflection'), false);
  assert.equal(JSON.stringify(summary).includes('private-signature'), false);
});

test('handles missing or malformed planner fields safely', () => {
  const summary = summarizePlannerAdminRecord({ goals: 'not-an-array', ratings: null });

  assert.equal(summary.profile.name, '');
  assert.equal(summary.progress.goalsNamed, 0);
  assert.equal(summary.progress.total.percent, 0);
});
