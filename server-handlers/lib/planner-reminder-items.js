function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function daysBetween(start, end) {
  return (Date.parse(`${end}T00:00:00.000Z`) - Date.parse(`${start}T00:00:00.000Z`)) / 86_400_000;
}

function appendReminder(items, key, label, dueDate, status, localDate, previousReminderDates) {
  const text = typeof label === 'string' ? label.trim() : '';
  const normalizedStatus = String(status ?? 'not-started').toLowerCase();
  if (!text || normalizedStatus === 'achieved' || !isValidDate(dueDate) || dueDate > localDate) return;

  const lastReminderDate = previousReminderDates[key];
  if (lastReminderDate === localDate) return;
  if (isValidDate(lastReminderDate) && daysBetween(lastReminderDate, localDate) < 7) return;

  items.push({ key, label: text.slice(0, 120), dueDate });
}

export function collectDuePlannerItems(planner, year, localDate, previousReminderDates = {}) {
  if (!isValidDate(localDate)) throw new Error('A valid local reminder date is required.');
  if (!planner || typeof planner !== 'object' || Array.isArray(planner)) return [];

  const reminderDates = previousReminderDates
    && typeof previousReminderDates === 'object'
    && !Array.isArray(previousReminderDates)
    ? previousReminderDates
    : {};
  const reminders = [];

  const goals = Array.isArray(planner.goals) ? planner.goals : [];
  goals.forEach((goal, index) => {
    if (!goal || typeof goal !== 'object' || Array.isArray(goal)) return;
    const goalId = typeof goal.id === 'string' && goal.id.trim() ? goal.id.slice(0, 120) : `goal-${index}`;
    appendReminder(
      reminders,
      `goal:${year}:${goalId}`,
      goal.goal,
      goal.goalDueDate,
      goal.goalStatus,
      localDate,
      reminderDates
    );
    appendReminder(
      reminders,
      `growth-milestone:${year}:${goalId}`,
      goal.growthMilestone,
      goal.growthMilestoneDueDate,
      goal.growthMilestoneStatus,
      localDate,
      reminderDates
    );
  });

  const milestones = Array.isArray(planner.focusMilestones) ? planner.focusMilestones : [];
  const milestoneDates = Array.isArray(planner.focusMilestoneDueDates) ? planner.focusMilestoneDueDates : [];
  const milestoneStatuses = Array.isArray(planner.focusMilestoneStatuses) ? planner.focusMilestoneStatuses : [];
  milestones.forEach((milestone, index) => {
    appendReminder(
      reminders,
      `focus-milestone:${year}:${index}`,
      milestone,
      milestoneDates[index],
      milestoneStatuses[index],
      localDate,
      reminderDates
    );
  });

  return reminders;
}
