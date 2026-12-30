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

export function getPlannerUserAvatarUrls(user) {
  const sources = [
    user?.user_metadata,
    user?.raw_user_meta_data,
    user?.app_metadata,
    user?.profile,
    ...(Array.isArray(user?.identities)
      ? user.identities.flatMap((identity) => [identity?.identity_data, identity?.user_metadata])
      : []),
  ].filter((source) => source && typeof source === 'object');
  const fields = [
    'avatar_url',
    'avatarUrl',
    'avatar',
    'picture',
    'picture_url',
    'photo_url',
    'photoUrl',
    'photoURL',
    'photo',
    'profile_picture',
    'profilePicture',
    'profile_image',
    'profileImage',
    'profile_image_url',
    'image_url',
    'imageUrl',
    'image',
  ];
  const urls = [];

  for (const source of sources) {
    for (const nestedSource of [source, source.profile, source.user]) {
      if (!nestedSource || typeof nestedSource !== 'object') continue;
      for (const field of fields) {
        const candidate = nestedSource[field];
        const values = typeof candidate === 'string'
          ? [candidate]
          : candidate && typeof candidate === 'object'
            ? [candidate.url, candidate.href, candidate.src, candidate.publicUrl, candidate.public_url]
            : [];
        for (const value of values) {
          if (typeof value !== 'string') continue;
          try {
            const url = new URL(value);
            if (url.protocol === 'https:' && !urls.includes(url.toString())) urls.push(url.toString());
          } catch {
            continue;
          }
        }
      }
    }
  }
  return urls;
}

export function getPlannerUserAvatarUrl(user) {
  return getPlannerUserAvatarUrls(user)[0] || '';
}
