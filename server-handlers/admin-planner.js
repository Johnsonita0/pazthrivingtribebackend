import { authenticateAdmin } from './lib/admin-auth.js';
import { serializePlannerAdminDetails } from './lib/planner-admin-details.js';
import { summarizePlannerAdminRecord } from './lib/planner-admin-summary.js';
import { filterPlannerUsers, getPlannerUserAvatarUrls } from './lib/planner-admin-users.js';
import { downloadR2Object, isR2Configured, listR2ObjectKeys } from './lib/r2-storage.js';

const USER_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function jsonResponse(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function safeText(value, maxLength = 160) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function authProfile(user) {
  const metadata = user.user_metadata && typeof user.user_metadata === 'object' ? user.user_metadata : {};
  const avatarUrls = getPlannerUserAvatarUrls(user);
  return {
    userId: user.id,
    email: safeText(user.email, 254),
    displayName: safeText(metadata.full_name || metadata.name, 160) || safeText(user.email, 254),
    avatarUrl: avatarUrls[0] || '',
    avatarUrls,
    createdAt: user.created_at || null,
    lastSignInAt: user.last_sign_in_at || null,
  };
}

async function listAuthUsers(supabase) {
  const users = [];
  for (let page = 1; ; page += 1) {
    if (page > 1000) throw new Error('Planner user list exceeded the supported page limit.');
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const batch = Array.isArray(data?.users) ? data.users : [];
    users.push(...batch);
    if (batch.length < 1000) break;
  }
  return users;
}

function isMissingR2Object(error) {
  return ['NoSuchKey', 'NotFound', '404'].includes(error?.name)
    || ['NoSuchKey', 'NotFound', '404'].includes(error?.Code)
    || error?.$metadata?.httpStatusCode === 404;
}

async function getUserPlans(user, objectKeys) {
  if (!isR2Configured()) throw new Error('Planner cloud storage is not configured.');
  const prefix = `personal-planners/${user.id}/`;
  const keys = objectKeys || await listR2ObjectKeys(prefix);
  const years = keys
    .map((key) => {
      const match = key.match(new RegExp(`^personal-planners/${user.id}/(\\d{4})\\.json$`));
      return match ? Number(match[1]) : null;
    })
    .filter((year) => Number.isInteger(year) && year >= 1900 && year <= 2100)
    .sort((left, right) => right - left);

  const plans = [];
  let latestProfile = { name: '', gender: '' };
  for (const year of years) {
    let planner;
    try {
      planner = JSON.parse((await downloadR2Object(`${prefix}${year}.json`)).toString('utf8'));
    } catch (error) {
      if (isMissingR2Object(error)) continue;
      if (error instanceof SyntaxError) {
        console.error(`Planner record for account ${user.id} and year ${year} contains invalid JSON.`);
        throw new Error('A saved planner record could not be read.');
      }
      throw error;
    }
    if (!planner || typeof planner !== 'object' || Array.isArray(planner)) {
      throw new Error('A saved planner record has an invalid format.');
    }
    const summary = summarizePlannerAdminRecord(planner);
    if (!plans.length) latestProfile = {
      name: summary.profile.name,
      gender: summary.profile.gender,
    };
    plans.push({
      year,
      theme: summary.profile.theme,
      progress: summary.progress,
    });
  }

  return { plans, latestProfile };
}

export default async function handler(req, res) {
  if (req.method !== 'GET') return jsonResponse(res, 405, { error: 'Method not allowed.' });

  const auth = await authenticateAdmin(req);
  if (!auth.ok) return jsonResponse(res, auth.status, { error: auth.error });

  const userId = String(req.query?.userId || '').trim();
  try {
    if (!userId) {
      if (!isR2Configured()) return jsonResponse(res, 503, { error: 'Planner cloud storage is not configured.' });
      const [authUsers, objectKeys] = await Promise.all([
        listAuthUsers(auth.supabase),
        listR2ObjectKeys('personal-planners/'),
      ]);
      const users = filterPlannerUsers(authUsers, objectKeys).map(authProfile);
      return jsonResponse(res, 200, { users, count: users.length });
    }
    if (!USER_ID_PATTERN.test(userId)) return jsonResponse(res, 400, { error: 'A valid planner account ID is required.' });
    if (!isR2Configured()) return jsonResponse(res, 503, { error: 'Planner cloud storage is not configured.' });

    const { data, error } = await auth.supabase.auth.admin.getUserById(userId);
    if (error) throw error;
    if (!data?.user) return jsonResponse(res, 404, { error: 'Planner account not found.' });

    const user = data.user;
    const objectKeys = await listR2ObjectKeys(`personal-planners/${user.id}/`);
    if (!filterPlannerUsers([user], objectKeys).length) {
      return jsonResponse(res, 404, { error: 'This account has not used the planner.' });
    }
    const requestedYear = req.query?.year;
    if (requestedYear !== undefined) {
      const year = Number(requestedYear);
      if (!/^\d{4}$/.test(String(requestedYear)) || !Number.isInteger(year) || year < 1900 || year > 2100) {
        return jsonResponse(res, 400, { error: 'A valid planner year is required.' });
      }
      const planKey = `personal-planners/${user.id}/${year}.json`;
      if (!objectKeys.includes(planKey)) {
        return jsonResponse(res, 404, { error: 'No saved planner was found for that year.' });
      }
      let planner;
      try {
        planner = JSON.parse((await downloadR2Object(planKey)).toString('utf8'));
      } catch (error) {
        if (error instanceof SyntaxError) {
          console.error(`Planner record for account ${user.id} and year ${year} contains invalid JSON.`);
          throw new Error('A saved planner record could not be read.');
        }
        throw error;
      }
      if (!planner || typeof planner !== 'object' || Array.isArray(planner)) {
        throw new Error('A saved planner record has an invalid format.');
      }
      return jsonResponse(res, 200, {
        user: authProfile(user),
        plan: serializePlannerAdminDetails(planner, year),
      });
    }
    const { plans, latestProfile } = await getUserPlans(user, objectKeys);
    const profile = authProfile(user);
    return jsonResponse(res, 200, {
      user: {
        ...profile,
        name: latestProfile.name || profile.displayName,
        gender: latestProfile.gender,
      },
      plans,
    });
  } catch (error) {
    console.error('Planner admin data request failed:', error);
    return jsonResponse(res, 503, { error: 'Could not load planner account information.' });
  }
}
