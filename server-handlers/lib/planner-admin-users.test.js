import assert from 'node:assert/strict';
import test from 'node:test';
import {
  filterPlannerUsers,
  getPlannerUserAvatarUrl,
  getPlannerUserAvatarUrls,
} from './planner-admin-users.js';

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

test('returns unique avatar candidates from common auth and provider profile fields', () => {
  const user = {
    user_metadata: { avatar_url: 'https://storage.example/avatar.png' },
    raw_user_meta_data: { profile_picture: 'https://legacy.example/avatar.png' },
    identities: [{
      identity_data: {
        picture: 'https://google.example/avatar.png',
        profile_image: { url: 'https://google.example/alternate.png' },
        photo_url: 'http://insecure.example/avatar.png',
      },
    }],
  };

  assert.deepEqual(getPlannerUserAvatarUrls(user), [
    'https://storage.example/avatar.png',
    'https://legacy.example/avatar.png',
    'https://google.example/avatar.png',
    'https://google.example/alternate.png',
  ]);
  assert.equal(getPlannerUserAvatarUrl(user), 'https://storage.example/avatar.png');
});
