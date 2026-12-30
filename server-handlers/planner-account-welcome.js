import process from 'node:process';
import { createClient } from '@supabase/supabase-js';
import { sendPlannerWelcomeEmail } from './lib/planner-welcome-email.js';

const USER_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function jsonResponse(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function parseBody(body) {
  if (typeof body !== 'string') return body;
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

function validPlannerYear(value) {
  const year = Number(value);
  return Number.isInteger(year) && year >= 1900 && year <= 2100 ? year : null;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return jsonResponse(res, 405, { error: 'Method not allowed.' });

  const body = parseBody(req.body);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return jsonResponse(res, 400, { error: 'Invalid JSON request body.' });
  }
  const userId = String(body.userId || '').trim();
  const year = validPlannerYear(body.year);
  if (!USER_ID_PATTERN.test(userId)) return jsonResponse(res, 400, { error: 'A valid planner account ID is required.' });
  if (!year) return jsonResponse(res, 400, { error: 'Choose a year between 1900 and 2100.' });

  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) return jsonResponse(res, 503, { error: 'Planner account verification is not configured.' });

  try {
    const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
    if (!token) return jsonResponse(res, 401, { error: 'Sign in to request your planner welcome email.' });

    const { data, error } = await supabase.auth.getUser(token);
    const user = data?.user;
    if (error || !user) return jsonResponse(res, 401, { error: 'Your session has expired. Sign in again.' });
    if (user.id !== userId) return jsonResponse(res, 403, { error: 'You can only request a welcome email for your own account.' });
    if (!user.email) return jsonResponse(res, 404, { error: 'Planner account not found.' });

    const createdAt = Date.parse(user.created_at || '');
    const accountIsNew = Number.isFinite(createdAt) && Date.now() - createdAt <= 30 * 60 * 1000;
    const welcomeIsPending = user.user_metadata?.planner_welcome_pending === true;
    if (!accountIsNew && !welcomeIsPending) {
      return jsonResponse(res, 200, { sent: false, reason: 'not-a-new-account' });
    }

    const result = await sendPlannerWelcomeEmail({ user, year, type: 'account' });
    if (result.sent && welcomeIsPending) {
      const { error: updateError } = await supabase.auth.admin.updateUserById(user.id, {
        user_metadata: { ...user.user_metadata, planner_welcome_pending: false },
      });
      if (updateError) console.error('Planner account welcome state could not be cleared:', updateError);
    }
    return jsonResponse(res, 200, result);
  } catch (error) {
    console.error('Planner account welcome email failed:', error);
    return jsonResponse(res, 503, { error: 'Could not send the planner welcome email right now.' });
  }
}
