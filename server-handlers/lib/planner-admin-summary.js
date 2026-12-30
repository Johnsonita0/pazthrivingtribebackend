function valuesFor(planner, key, length) {
  const values = Array.isArray(planner[key]) ? planner[key] : [];
  return Array.from({ length }, (_, index) => values[index] ?? '');
}

function percentProgress(values) {
  const completed = values.filter((value) => String(value ?? '').trim().length > 0).length;
  return {
    completed,
    total: values.length,
    percent: values.length ? Math.round((completed / values.length) * 100) : 0,
  };
}

function countGoalProgress(goals) {
  const validGoals = Array.isArray(goals)
    ? goals.filter((goal) => goal && typeof goal === 'object' && !Array.isArray(goal))
    : [];
  const namedGoals = validGoals.filter((goal) => String(goal.goal ?? '').trim());
  return {
    goalsNamed: namedGoals.length,
    goalsActionable: namedGoals.filter((goal) => String(goal.action ?? '').trim()).length,
    validGoals,
  };
}

export function summarizePlannerAdminRecord(value) {
  const planner = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const goals = countGoalProgress(planner.goals);
  const life = percentProgress([
    planner.name,
    planner.gender,
    planner.theme,
    ...valuesFor(planner, 'review', 7),
    planner.lesson,
    ...valuesFor(planner, 'ratings', 10),
    ...valuesFor(planner, 'focusAreas', 3),
  ]);
  const growth = percentProgress([
    ...valuesFor(planner, 'growth', 7),
    ...valuesFor(planner, 'qualities', 3),
    ...valuesFor(planner, 'focusMilestones', 3),
    ...goals.validGoals
      .filter((goal) => String(goal.goal ?? '').trim())
      .flatMap((goal) => [goal.growthFocusIndex, goal.growthMilestone, goal.growthAchievement]),
  ]);
  const year = percentProgress([
    ...goals.validGoals.flatMap((goal) => [goal.goal, goal.action]),
    planner.firstStep,
    ...valuesFor(planner, 'stop', 5),
    ...valuesFor(planner, 'start', 5),
    ...valuesFor(planner, 'continue', 5),
    ...valuesFor(planner, 'accountability', 4),
    planner.word,
    planner.signature,
    planner.signedDate,
    planner.declarationAgreed === true ? 'confirmed' : '',
  ]);
  const sections = [life, growth, year];
  const completed = sections.reduce((total, section) => total + section.completed, 0);
  const total = sections.reduce((sum, section) => sum + section.total, 0);
  const gender = planner.gender === 'woman' ? 'female' : planner.gender === 'man' ? 'male' : planner.gender;

  return {
    profile: {
      name: typeof planner.name === 'string' ? planner.name.trim().slice(0, 160) : '',
      gender: gender === 'female' || gender === 'male' ? gender : '',
      theme: typeof planner.theme === 'string' ? planner.theme.trim().slice(0, 160) : '',
    },
    progress: {
      life,
      growth,
      year,
      total: {
        completed,
        total,
        percent: total ? Math.round((completed / total) * 100) : 0,
      },
      goalsNamed: goals.goalsNamed,
      goalsActionable: goals.goalsActionable,
    },
  };
}
