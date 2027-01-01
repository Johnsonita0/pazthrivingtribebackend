import assert from 'node:assert/strict';
import test from 'node:test';
import { isValidPushEndpoint } from './planner-notifications.js';

test('push endpoints accept supported HTTPS push services only', () => {
  assert.equal(isValidPushEndpoint('https://fcm.googleapis.com/fcm/send/device'), true);
  assert.equal(isValidPushEndpoint('https://web.push.apple.com/device'), true);
  assert.equal(isValidPushEndpoint('http://fcm.googleapis.com/fcm/send/device'), false);
  assert.equal(isValidPushEndpoint('https://fcm.googleapis.com.attacker.example/device'), false);
  assert.equal(isValidPushEndpoint('https://fcm.googleapis.com:444/device'), false);
});
