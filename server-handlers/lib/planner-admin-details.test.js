import assert from 'node:assert/strict';
import test from 'node:test';
import { serializePlannerAdminDetails } from './planner-admin-details.js';

test('serializes a planner year with its answers while excluding unrelated private fields', () => {
  const plan = serializePlannerAdminDetails({
    name: 'Planner member',
    review: ['A private reflection'],
    ratings: [5, '4', 0],
    goals: [{
      goal: 'A private goal',
      action: 'A private action',
      goalDueDate: '2027-06-01',
      goalStatus: 'in-progress',
      growthAchievement: 'A private achievement',
      password: 'must-not-leak',
    }],
    signature: 'data:image/png;base64,YWJj',
    access_token: 'must-not-leak',
    pushSubscription: { endpoint: 'must-not-leak' },
  }, 2027);

  assert.equal(plan.year, 2027);
  assert.equal(plan.review[0], 'A private reflection');
  assert.deepEqual(plan.ratings.slice(0, 3), [5, 4, null]);
  assert.equal(plan.goals[0].goal, 'A private goal');
  assert.equal(plan.goals[0].growthAchievement, 'A private achievement');
  assert.equal(Object.hasOwn(plan.goals[0], 'password'), false);
  assert.equal(plan.signature, 'data:image/png;base64,YWJj');
  assert.equal(Object.hasOwn(plan, 'access_token'), false);
  assert.equal(Object.hasOwn(plan, 'pushSubscription'), false);
});

test('handles malformed planner values and rejects unsafe signature sources', () => {
  const plan = serializePlannerAdminDetails({
    review: 'not-an-array',
    goals: [{ goal: 42 }, null, 'invalid'],
    signature: 'https://example.invalid/signature.png',
  }, 2027);

  assert.deepEqual(plan.review, Array(7).fill(''));
  assert.deepEqual(plan.goals, [{
    goal: '',
    action: '',
    goalDueDate: '',
    goalStatus: '',
    growthFocusIndex: '',
    growthMilestone: '',
    growthMilestoneDueDate: '',
    growthMilestoneStatus: '',
    growthAchievement: '',
  }]);
  assert.equal(plan.signature, '');
});
