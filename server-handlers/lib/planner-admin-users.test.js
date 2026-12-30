import assert from 'node:assert/strict';
import test from 'node:test';
import { filterPlannerUsers, getPlannerUserAvatarUrl } from './planner-admin-users.js';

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

test('resolves planner avatars from auth metadata and provider identity data', () => {
  assert.equal(
    getPlannerUserAvatarUrl({
      user_metadata: { avatar_url: 'https://storage.example/avatar.png' },
      identities: [{ identity_data: { picture: 'https://google.example/avatar.png' } }],
    }),
    'https://storage.example/avatar.png',
  );
  assert.equal(
    getPlannerUserAvatarUrl({
      user_metadata: {},
      identities: [{ identity_data: { picture: 'https://google.example/avatar.png' } }],
    }),
    'https://google.example/avatar.png',
  );
  assert.equal(
    getPlannerUserAvatarUrl({
      user_metadata: { avatar_url: 'http://insecure.example/avatar.png' },
      identities: [{ identity_data: { picture: 'javascript:alert(1)' } }],
    }),
    '',
  );
});
