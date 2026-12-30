import assert from 'node:assert/strict';
import test from 'node:test';
import { filterPlannerUsers } from './planner-admin-users.js';

test('includes planner signups and accounts with planner storage, not unrelated site users', () => {
  const users = [
    { id: 'planner-signup', user_metadata: { app_source: 'paz-personal-planner' } },
    { id: 'google-planner', user_metadata: { provider: 'google' } },
    { id: 'site-user', user_metadata: { app_source: 'website' } },
  ];
  const objectKeys = ['personal-planners/google-planner/welcome-email/account.json'];

  assert.deepEqual(
    filterPlannerUsers(users, objectKeys).map((user) => user.id),
    ['planner-signup', 'google-planner'],
  );
});
