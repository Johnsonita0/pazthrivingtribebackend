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

export function getPlannerUserAvatarUrl(user) {
  const metadata = user.user_metadata && typeof user.user_metadata === 'object'
    ? user.user_metadata
    : {};
  const identityMetadata = Array.isArray(user.identities)
    ? user.identities
      .map((identity) => identity.identity_data)
      .filter((identity) => identity && typeof identity === 'object')
    : [];
  const sources = [metadata, ...identityMetadata];
  const fields = ['avatar_url', 'picture', 'photo_url', 'photoURL', 'avatarUrl', 'profile_image_url', 'image_url'];

  for (const source of sources) {
    for (const field of fields) {
      const value = source[field];
      if (typeof value !== 'string') continue;
      try {
        const url = new URL(value);
        if (url.protocol === 'https:') return url.toString();
      } catch {
        continue;
      }
    }
  }
  return '';
}
