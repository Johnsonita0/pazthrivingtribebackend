import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getPlannerStepReminderDueAt,
  getPlannerStepReminderKey,
  getPlannerStepReminderPayload,
  isPlannerGuideStepComplete,
  isPlannerStepReminderDue
} from './planner-step-reminder-state.js';

test('planner step reminder keys validate and isolate each account, year, and step', () => {
  assert.equal(
    getPlannerStepReminderKey('user_123', 2027, 'life'),
    'planner-step-reminders/user_123/2027/life.json'
  );
  assert.throws(() => getPlannerStepReminderKey('../other', 2027, 'life'));
  assert.throws(() => getPlannerStepReminderKey('user_123', 2027, 'admin'));
});

test('saved planner data or completion flags suppress completed planner steps', () => {
  assert.equal(isPlannerGuideStepComplete({ lifeSetupComplete: true }, 'life'), true);
  assert.equal(isPlannerGuideStepComplete({ yearSetupComplete: true }, 'year'), true);
  assert.equal(isPlannerGuideStepComplete({ growthSetupComplete: true }, 'growth'), true);
  assert.equal(isPlannerGuideStepComplete({ growthSetupComplete: false }, 'growth'), false);
  assert.equal(isPlannerGuideStepComplete({ goals: [{ goal: 'Read', action: 'Read daily' }] }, 'year'), true);
  assert.equal(isPlannerGuideStepComplete({ growth: ['Practice daily'] }, 'growth'), true);
  assert.equal(isPlannerGuideStepComplete({ goals: [{ goal: 'Read' }] }, 'year'), false);
});

test('unfinished step reminders are scheduled exactly ten minutes later', () => {
  assert.equal(
    getPlannerStepReminderDueAt('2026-12-30T10:00:00.000Z'),
    '2026-12-30T10:10:00.000Z'
  );
  assert.throws(() => getPlannerStepReminderDueAt('not a time'));
});

test('step reminders become due once and carry Mentor Charles identity', () => {
  const dueAt = '2026-12-30T10:10:00.000Z';
  assert.equal(isPlannerStepReminderDue({ dueAt }, Date.parse(dueAt)), true);
  assert.equal(isPlannerStepReminderDue({ dueAt, sentAt: dueAt }, Date.parse(dueAt)), false);
  assert.equal(isPlannerStepReminderDue({ dueAt, cancelledAt: dueAt }, Date.parse(dueAt)), false);
  assert.deepEqual(getPlannerStepReminderPayload(2027, 'year'), {
    title: 'Mentor Charles | PAZ Planner',
    body: 'Your Current Year plan is still unfinished. Pick up where you left off.',
    icon: '/mentor-charles-robot.png',
    url: '/planner/?year=2027&mentorStep=year',
    tag: 'paz-planner-step-2027-year'
  });
});
