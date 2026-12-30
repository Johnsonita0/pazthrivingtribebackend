export function filterPlannerUsers(users, objectKeys) {
  const plannerIds = new Set(
    objectKeys
      .map((key) => key.match(/^personal-planners\/([^/]+)\//)?.[1])
      .filter(Boolean),
  );
  return users.filter((user) => (
    user.user_metadata?.app_source === 'paz-personal-planner'
    || plannerIds.has(user.id)
  ));
}
