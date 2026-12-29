import { createClient } from '@supabase/supabase-js';
import { downloadR2Object, isR2Configured, listR2ObjectKeys, uploadR2Object } from './lib/r2-storage.js';

const MAX_PLANNER_BYTES = 100 * 1024;
const jsonResponse = (res, status, body) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
};

function parseRequestBody(body) {
  if (typeof body === 'string') {
    try {
      return JSON.parse(body);
    } catch {
      return null;
    }
  }
  return body && typeof body === 'object' ? body : null;
}

function isMissingR2Object(error) {
  return ['NoSuchKey', 'NotFound', '404'].includes(error?.name)
    || ['NoSuchKey', 'NotFound', '404'].includes(error?.Code)
    || error?.$metadata?.httpStatusCode === 404;
}

function validPlannerYear(value) {
  const year = Number(value);
  return Number.isInteger(year) && year >= 1900 && year <= 2100 ? year : null;
}

export default async function handler(req, res) {
  if (!['GET', 'PUT'].includes(req.method)) return jsonResponse(res, 405, { error: 'Method not allowed.' });
  if (!isR2Configured()) return jsonResponse(res, 503, { error: 'Planner cloud storage is not configured.' });

  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(res, 503, { error: 'Planner sign-in verification is not configured.' });
  }

  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return jsonResponse(res, 401, { error: 'Sign in to access your planner.' });

  const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
  const { data: userData, error: userError } = await supabase.auth.getUser(token);
  const user = userData?.user;
  if (userError || !user) return jsonResponse(res, 401, { error: 'Your session has expired. Sign in again.' });

  const userPrefix = `personal-planners/${user.id}/`;
  if (req.method === 'GET') {
    const requestedYear = req.query?.year;
    if (requestedYear === undefined) {
      try {
        const keys = await listR2ObjectKeys(userPrefix);
        const years = [...new Set(keys
          .map((key) => key.match(/^personal-planners\/[^/]+\/(\d{4})\.json$/)?.[1])
          .filter(Boolean)
          .map(Number))]
          .sort((left, right) => right - left);
        return jsonResponse(res, 200, { years });
      } catch (error) {
        console.error('Planner R2 list failed:', error);
        return jsonResponse(res, 503, { error: 'Could not list your saved annual plans.' });
      }
    }

    const year = validPlannerYear(requestedYear);
    if (!year) return jsonResponse(res, 400, { error: 'Choose a year between 1900 and 2100.' });
    const key = `${userPrefix}${year}.json`;
    try {
      const contents = await downloadR2Object(key);
      let planner;
      try {
        planner = JSON.parse(contents.toString('utf8'));
      } catch {
        console.error('Planner R2 object contains invalid JSON.');
        return jsonResponse(res, 500, { error: 'Your saved planner could not be read. Contact support before editing it.' });
      }
      if (!planner || typeof planner !== 'object' || Array.isArray(planner)) {
        return jsonResponse(res, 500, { error: 'Your saved planner has an invalid format. Contact support before editing it.' });
      }
      return jsonResponse(res, 200, { planner });
    } catch (error) {
      if (isMissingR2Object(error)) return jsonResponse(res, 200, { planner: null });
      console.error('Planner R2 read failed:', error);
      return jsonResponse(res, 503, { error: 'Could not load your planner from cloud storage.' });
    }
  }

  const body = parseRequestBody(req.body);
  const year = validPlannerYear(body?.year);
  if (!year) return jsonResponse(res, 400, { error: 'Choose a year between 1900 and 2100.' });
  const planner = body?.planner;
  if (!planner || typeof planner !== 'object' || Array.isArray(planner)) {
    return jsonResponse(res, 400, { error: 'A valid planner object is required.' });
  }

  const serializedPlanner = JSON.stringify(planner);
  if (Buffer.byteLength(serializedPlanner, 'utf8') > MAX_PLANNER_BYTES) {
    return jsonResponse(res, 413, { error: 'Your planner is too large to save.' });
  }

  try {
    await uploadR2Object(`${userPrefix}${year}.json`, Buffer.from(serializedPlanner, 'utf8'), 'application/json; charset=utf-8');
    return jsonResponse(res, 200, { saved: true });
  } catch (error) {
    console.error('Planner R2 save failed:', error);
    return jsonResponse(res, 503, { error: 'Could not save your planner to cloud storage. Your changes are still on this screen; try again.' });
  }
}
