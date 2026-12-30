import { createHash } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

export const PLANNER_PUSH_PREFIX = 'planner-push-subscriptions/';

export function createPlannerAdminClient() {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('Planner notification authentication is not configured.');
  }
  return createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
}

export function getPlannerPushObjectKey(userId, endpoint) {
  const endpointHash = createHash('sha256').update(endpoint).digest('hex');
  return `${PLANNER_PUSH_PREFIX}${userId}/${endpointHash}.json`;
}

export function isMissingPlannerPushObject(error) {
  return ['NoSuchKey', 'NotFound', '404'].includes(error?.name)
    || ['NoSuchKey', 'NotFound', '404'].includes(error?.Code)
    || error?.$metadata?.httpStatusCode === 404;
}

export function getPlannerVapidConfiguration() {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) {
    throw new Error('Planner device notifications are not configured.');
  }
  return {
    publicKey,
    privateKey,
    subject: process.env.VAPID_SUBJECT || 'mailto:support@pazthrivingtribe.org'
  };
}

export function sendPlannerJson(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

export function parsePlannerBody(body) {
  if (typeof body === 'string') {
    try {
      return JSON.parse(body);
    } catch {
      return null;
    }
  }
  return body && typeof body === 'object' ? body : null;
}

export async function getPlannerUser(req, supabase) {
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return null;
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user) return null;
  return data.user;
}
