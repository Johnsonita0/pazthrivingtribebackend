export const PLANNER_GUIDE_STEPS = Object.freeze({
  life: Object.freeze({
    label: 'My Life',
    message: 'Your My Life reflection is still unfinished. Pick up where you left off.'
  }),
  year: Object.freeze({
    label: 'Current Year',
    message: 'Your Current Year plan is still unfinished. Pick up where you left off.'
  }),
  growth: Object.freeze({
    label: 'My Growth',
    message: 'Your My Growth step is still unfinished. Pick up where you left off.'
  })
});

export function getPlannerStepReminderKey(userId, year, step) {
  if (typeof userId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(userId)) {
    throw new Error('A valid planner user ID is required.');
  }
  if (!Number.isInteger(Number(year)) || Number(year) < 1900 || Number(year) > 2100) {
    throw new Error('A valid planner year is required.');
  }
  if (!Object.hasOwn(PLANNER_GUIDE_STEPS, step)) {
    throw new Error('A valid planner step is required.');
  }
  return `planner-step-reminders/${userId}/${Number(year)}/${step}.json`;
}

export function isPlannerGuideStepComplete(planner, step) {
  if (!planner || typeof planner !== 'object' || Array.isArray(planner)) return false;
  if (!Object.hasOwn(PLANNER_GUIDE_STEPS, step)) return false;
  if (step === 'life') return planner.lifeSetupComplete === true;
  if (step === 'year') {
    return planner.yearSetupComplete === true || (Array.isArray(planner.goals)
      && planner.goals.some((goal) => (
        String(goal?.goal ?? '').trim() && String(goal?.action ?? '').trim()
      )));
  }
  if (planner.growthSetupComplete === true) return true;
  const goals = Array.isArray(planner.goals) ? planner.goals : [];
  const values = [
    ...(Array.isArray(planner.growth) ? planner.growth : []),
    ...(Array.isArray(planner.qualities) ? planner.qualities : []),
    ...(Array.isArray(planner.focusMilestones) ? planner.focusMilestones : []),
    ...(Array.isArray(planner.focusMilestoneDueDates) ? planner.focusMilestoneDueDates : []),
    ...(Array.isArray(planner.focusMilestoneStatuses)
      ? planner.focusMilestoneStatuses.filter((status) => status !== 'not-started')
      : []),
    ...goals.flatMap((goal) => [
      goal?.growthFocusIndex,
      goal?.growthMilestone,
      goal?.growthMilestoneDueDate,
      goal?.growthMilestoneStatus !== 'not-started' ? goal?.growthMilestoneStatus : '',
      goal?.growthAchievement
    ])
  ];
  return values.some((value) => String(value ?? '').trim());
}

export function getPlannerStepReminderDueAt(now = Date.now()) {
  const nowTime = now instanceof Date
    ? now.getTime()
    : typeof now === 'string'
      ? Date.parse(now)
      : Number(now);
  if (!Number.isFinite(nowTime)) throw new Error('A valid planner reminder time is required.');
  return new Date(nowTime + 10 * 60 * 1000).toISOString();
}

export function isPlannerStepReminderDue(record, now = Date.now()) {
  if (!record || record.sentAt || record.cancelledAt || record.completedAt) return false;
  const dueAt = Date.parse(record.dueAt);
  const nowTime = now instanceof Date ? now.getTime() : Number(now);
  return Number.isFinite(dueAt) && Number.isFinite(nowTime) && dueAt <= nowTime;
}

export function getPlannerStepReminderPayload(year, step) {
  const definition = PLANNER_GUIDE_STEPS[step];
  if (!definition) throw new Error('A valid planner step is required.');
  return {
    title: 'Mentor Charles | PAZ Planner',
    body: definition.message,
    icon: '/mentor-charles-robot.png',
    url: `/planner/?year=${Number(year)}&mentorStep=${step}`,
    tag: `paz-planner-step-${Number(year)}-${step}`
  };
}
