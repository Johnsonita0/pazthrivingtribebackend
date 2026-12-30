import assert from 'node:assert/strict';
import test from 'node:test';
import { collectDuePlannerItems } from './planner-reminder-items.js';

test('collects due goals and both milestone types while ignoring future, blank, and achieved items', () => {
  const reminders = collectDuePlannerItems({
    goals: [
      {
        id: 'goal-1',
        goal: 'Finish a course',
        goalDueDate: '2026-06-01',
        goalStatus: 'in-progress',
        growthMilestone: 'Complete the first module',
        growthMilestoneDueDate: '2026-05-30',
        growthMilestoneStatus: 'not-started'
      },
      { id: 'goal-2', goal: 'Save money', goalDueDate: '2026-06-10', goalStatus: 'not-started' },
      { id: 'goal-3', goal: 'Read a book', goalDueDate: '2026-05-01', goalStatus: 'achieved' }
    ],
    focusMilestones: ['Exercise regularly', '', 'Volunteer'],
    focusMilestoneDueDates: ['2026-05-20', '2026-05-20', 'not-a-date'],
    focusMilestoneStatuses: ['in-progress', 'not-started', 'not-started']
  }, 2026, '2026-06-01');

  assert.deepEqual(reminders.map(({ key }) => key), [
    'goal:2026:goal-1',
    'growth-milestone:2026:goal-1',
    'focus-milestone:2026:0'
  ]);
});

test('sends the first overdue reminder and repeats only after seven local days', () => {
  const planner = {
    goals: [{ id: 'goal-1', goal: 'Practice piano', goalDueDate: '2026-05-01', goalStatus: 'in-progress' }]
  };
  const reminderDates = { 'goal:2026:goal-1': '2026-05-25' };

  assert.deepEqual(collectDuePlannerItems(planner, 2026, '2026-05-31', reminderDates), []);
  assert.deepEqual(
    collectDuePlannerItems(planner, 2026, '2026-06-01', reminderDates).map(({ key }) => key),
    ['goal:2026:goal-1']
  );
});

test('does not send the same item twice on its due date or for an achieved item', () => {
  const planner = {
    goals: [{ id: 'goal-1', goal: 'Submit application', goalDueDate: '2026-06-01', goalStatus: 'in-progress' }]
  };

  assert.deepEqual(
    collectDuePlannerItems(planner, 2026, '2026-06-01', { 'goal:2026:goal-1': '2026-06-01' }),
    []
  );
  planner.goals[0].goalStatus = 'Achieved';
  assert.deepEqual(collectDuePlannerItems(planner, 2026, '2026-06-08'), []);
});
