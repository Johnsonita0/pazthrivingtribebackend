function text(value) {
  return typeof value === 'string' ? value : '';
}

function arrayOfText(value, length) {
  const values = Array.isArray(value) ? value : [];
  return Array.from({ length }, (_, index) => text(values[index]));
}

function safeSignature(value) {
  if (
    typeof value !== 'string'
    || value.length > 100_000
    || !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i.test(value)
  ) return '';
  return value;
}

export function serializePlannerAdminDetails(value, year) {
  const planner = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const goals = Array.isArray(planner.goals)
    ? planner.goals
      .filter((goal) => goal && typeof goal === 'object' && !Array.isArray(goal))
      .map((goal) => ({
        goal: text(goal.goal),
        action: text(goal.action),
        goalDueDate: text(goal.goalDueDate),
        goalStatus: text(goal.goalStatus),
        growthFocusIndex: typeof goal.growthFocusIndex === 'string' || typeof goal.growthFocusIndex === 'number'
          ? String(goal.growthFocusIndex)
          : '',
        growthMilestone: text(goal.growthMilestone),
        growthMilestoneDueDate: text(goal.growthMilestoneDueDate),
        growthMilestoneStatus: text(goal.growthMilestoneStatus),
        growthAchievement: text(goal.growthAchievement),
      }))
    : [];

  return {
    year,
    name: text(planner.name),
    gender: text(planner.gender),
    theme: text(planner.theme),
    review: arrayOfText(planner.review, 7),
    lesson: text(planner.lesson),
    ratings: Array.from({ length: 10 }, (_, index) => {
      const rating = Number(Array.isArray(planner.ratings) ? planner.ratings[index] : null);
      return Number.isInteger(rating) && rating >= 1 && rating <= 5 ? rating : null;
    }),
    focusAreas: arrayOfText(planner.focusAreas, 3),
    growth: arrayOfText(planner.growth, 7),
    qualities: arrayOfText(planner.qualities, 3),
    focusMilestones: arrayOfText(planner.focusMilestones, 3),
    focusMilestoneDueDates: arrayOfText(planner.focusMilestoneDueDates, 3),
    focusMilestoneStatuses: arrayOfText(planner.focusMilestoneStatuses, 3),
    goals,
    firstStep: text(planner.firstStep),
    stop: arrayOfText(planner.stop, 5),
    start: arrayOfText(planner.start, 5),
    continue: arrayOfText(planner.continue, 5),
    accountability: arrayOfText(planner.accountability, 4),
    word: text(planner.word),
    signature: safeSignature(planner.signature),
    signedDate: text(planner.signedDate),
    declarationAgreed: planner.declarationAgreed === true,
  };
}
