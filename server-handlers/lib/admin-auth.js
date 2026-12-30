import process from 'node:process';
import { createClient } from '@supabase/supabase-js';

const configuredEmails = (process.env.ADMIN_EMAILS || '')
  .split(',')
  .map((email) => email.trim().toLowerCase())
  .filter(Boolean);
const configuredUserIds = (process.env.ADMIN_USER_IDS || '')
  .split(',')
  .map((id) => id.trim())
  .filter(Boolean);

export async function authenticateAdmin(req) {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    return { ok: false, status: 503, error: 'Admin access is not configured.' };
  }

  const token = String(req.headers.authorization || req.headers['x-access-token'] || '')
    .replace(/^Bearer\s+/i, '')
    .trim();
  if (!token) return { ok: false, status: 401, error: 'Missing access token.' };

  try {
    const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data?.user) {
      return { ok: false, status: 401, error: 'Invalid or expired access token.' };
    }

    const user = data.user;
    let isAdmin = configuredEmails.includes(String(user.email || '').toLowerCase())
      || configuredUserIds.includes(user.id);
    if (!isAdmin) {
      const { data: adminRows, error: adminError } = await supabase
        .from('site_admins')
        .select('uid')
        .eq('uid', user.id)
        .limit(1);
      if (!adminError && Array.isArray(adminRows) && adminRows.length > 0) isAdmin = true;
    }
    if (!isAdmin && user.email) {
      const { data: adminRows, error: adminError } = await supabase
        .from('site_admins')
        .select('email')
        .eq('email', user.email)
        .limit(1);
      if (!adminError && Array.isArray(adminRows) && adminRows.length > 0) isAdmin = true;
    }
    if (!isAdmin) return { ok: false, status: 403, error: 'User is not authorized to manage planner accounts.' };

    return { ok: true, supabase, user };
  } catch (error) {
    console.error('Planner admin authorization failed:', error);
    return { ok: false, status: 500, error: 'Could not verify administrator access.' };
  }
}
