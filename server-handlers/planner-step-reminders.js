import { createHash, timingSafeEqual } from 'node:crypto';
import * as webpush from 'web-push';
import {
  PLANNER_PUSH_PREFIX,
  createPlannerAdminClient,
  getPlannerUser,
  getPlannerVapidConfiguration,
  isMissingPlannerPushObject,
  parsePlannerBody,
  sendPlannerJson
} from './lib/planner-notifications.js';
import {
  getPlannerStepReminderDueAt,
  getPlannerStepReminderKey,
  getPlannerStepReminderPayload,
  isPlannerGuideStepComplete,
  isPlannerStepReminderDue
} from './lib/planner-step-reminder-state.js';
import {
  deleteR2Object,
  downloadR2Object,
  isR2Configured,
  listR2ObjectKeys,
  uploadR2Object,
  uploadR2ObjectIfAbsent
} from './lib/r2-storage.js';

const STEP_REMINDER_PREFIX = 'planner-step-reminders/';
const STEP_REMINDER_LOCK_PREFIX = 'planner-step-reminder-locks/';
const PLANNER_PREFIX = 'personal-planners/';
const LOCK_TIMEOUT_MS = 2 * 60 * 1000;
const RETRY_DELAY_MS = 60 * 1000;
const MAX_REMINDER_AGE_MS = 24 * 60 * 60 * 1000;

function isAuthorizedCron(req) {
  const secret = process.env.CRON_SECRET;
  const authorization = String(req.headers.authorization || '');
  if (!secret || !authorization.startsWith('Bearer ')) return false;
  const supplied = Buffer.from(authorization.slice(7));
  const expected = Buffer.from(secret);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function validYear(value) {
  const year = Number(value);
  return Number.isInteger(year) && year >= 1900 && year <= 2100 ? year : null;
}

async function readJsonObject(key) {
  try {
    return JSON.parse((await downloadR2Object(key)).toString('utf8'));
  } catch (error) {
    if (isMissingPlannerPushObject(error)) return null;
    throw error;
  }
}

async function readSavedPlanner(userId, year) {
  const planner = await readJsonObject(`${PLANNER_PREFIX}${userId}/${year}.json`);
  if (planner === null) return null;
  if (!planner || typeof planner !== 'object' || Array.isArray(planner)) {
    throw new Error('The saved planner has an invalid format.');
  }
  return planner;
}

async function hasActivePushSubscription(userId) {
  const keys = await listR2ObjectKeys(`${PLANNER_PUSH_PREFIX}${userId}/`);
  for (const key of keys) {
    const record = await readJsonObject(key);
    if (
      record?.userId === userId
      && typeof record.endpoint === 'string'
      && record.subscription?.endpoint === record.endpoint
    ) return true;
  }
  return false;
}

async function scheduleStepReminder(req, res) {
  const body = parsePlannerBody(req.body);
  const year = validYear(body?.year);
  const step = body?.step;
  if (!year) return sendPlannerJson(res, 400, { error: 'Choose a planner year between 1900 and 2100.' });

  let reminderKey;
  try {
    reminderKey = getPlannerStepReminderKey('validation-user', year, step);
  } catch {
    return sendPlannerJson(res, 400, { error: 'Choose a valid planner step.' });
  }

  const supabase = createPlannerAdminClient();
  const user = await getPlannerUser(req, supabase);
  if (!user) return sendPlannerJson(res, 401, { error: 'Sign in to schedule a planner reminder.' });
  if (!await hasActivePushSubscription(user.id)) {
    return sendPlannerJson(res, 409, { error: 'Enable device notifications before scheduling a step reminder.' });
  }

  const planner = await readSavedPlanner(user.id, year);
  if (isPlannerGuideStepComplete(planner, step)) {
    return sendPlannerJson(res, 200, { scheduled: false, completed: true });
  }

  reminderKey = getPlannerStepReminderKey(user.id, year, step);
  const current = await readJsonObject(reminderKey);
  if (current?.sentAt || current?.completedAt) {
    return sendPlannerJson(res, 200, { scheduled: false, alreadyReminded: true });
  }
  if (current?.dueAt && !current.cancelledAt) {
    return sendPlannerJson(res, 200, { scheduled: true, dueAt: current.dueAt });
  }

  const now = new Date();
  const reminder = {
    userId: user.id,
    year,
    step,
    dueAt: getPlannerStepReminderDueAt(now),
    sentSubscriptionHashes: [],
    createdAt: now.toISOString(),
    updatedAt: now.toISOString()
  };
  const created = await uploadR2ObjectIfAbsent(
    reminderKey,
    Buffer.from(JSON.stringify(reminder)),
    'application/json; charset=utf-8'
  );
  if (created) return sendPlannerJson(res, 200, { scheduled: true, dueAt: reminder.dueAt });

  const existing = await readJsonObject(reminderKey);
  if (!existing) return sendPlannerJson(res, 503, { error: 'The planner reminder could not be saved. Please try again.' });
  if (existing.sentAt || existing.completedAt) {
    return sendPlannerJson(res, 200, { scheduled: false, alreadyReminded: true });
  }
  return sendPlannerJson(res, 200, { scheduled: true, dueAt: existing.dueAt });
}

async function cancelStepReminder(req, res) {
  const body = parsePlannerBody(req.body);
  const year = validYear(body?.year);
  const step = body?.step;
  if (!year) return sendPlannerJson(res, 400, { error: 'Choose a planner year between 1900 and 2100.' });

  let reminderKey;
  try {
    reminderKey = getPlannerStepReminderKey('validation-user', year, step);
  } catch {
    return sendPlannerJson(res, 400, { error: 'Choose a valid planner step.' });
  }

  const supabase = createPlannerAdminClient();
  const user = await getPlannerUser(req, supabase);
  if (!user) return sendPlannerJson(res, 401, { error: 'Sign in to update a planner reminder.' });

  reminderKey = getPlannerStepReminderKey(user.id, year, step);
  const record = await readJsonObject(reminderKey);
  if (!record) return sendPlannerJson(res, 200, { cancelled: false });

  const now = new Date().toISOString();
  record.cancelledAt = now;
  record.completedAt = body.completed === true ? now : record.completedAt;
  record.updatedAt = now;
  await uploadR2Object(reminderKey, Buffer.from(JSON.stringify(record)), 'application/json; charset=utf-8');
  return sendPlannerJson(res, 200, { cancelled: true });
}

async function claimReminderLock(reminderKey, now) {
  const lockKey = `${STEP_REMINDER_LOCK_PREFIX}${createHash('sha256').update(reminderKey).digest('hex')}.json`;
  const lock = { claimedAt: now.toISOString() };
  const created = await uploadR2ObjectIfAbsent(
    lockKey,
    Buffer.from(JSON.stringify(lock)),
    'application/json; charset=utf-8'
  );
  if (created) return lockKey;

  const currentLock = await readJsonObject(lockKey);
  const claimedAt = Date.parse(currentLock?.claimedAt);
  if (!Number.isFinite(claimedAt) || now.getTime() - claimedAt <= LOCK_TIMEOUT_MS) return null;

  await deleteR2Object(lockKey);
  const reclaimed = await uploadR2ObjectIfAbsent(
    lockKey,
    Buffer.from(JSON.stringify(lock)),
    'application/json; charset=utf-8'
  );
  return reclaimed ? lockKey : null;
}

async function sendDueStepReminder(reminderKey, now) {
  const match = new RegExp(`^${STEP_REMINDER_PREFIX}([a-zA-Z0-9_-]{1,128})/(\\d{4})/(life|year|growth)\\.json$`).exec(reminderKey);
  if (!match) return { skipped: true };

  const [, userId, yearValue, step] = match;
  const year = Number(yearValue);
  const record = await readJsonObject(reminderKey);
  if (!record || record.userId !== userId || record.year !== year || record.step !== step) {
    throw new Error('The planner step reminder record does not match its storage key.');
  }
  if (!isPlannerStepReminderDue(record, now)) return { skipped: true };

  const dueAt = Date.parse(record.dueAt);
  if (now.getTime() - dueAt > MAX_REMINDER_AGE_MS) {
    await deleteR2Object(reminderKey);
    return { expired: true };
  }

  const planner = await readSavedPlanner(userId, year);
  if (isPlannerGuideStepComplete(planner, step)) {
    record.completedAt = now.toISOString();
    record.cancelledAt = now.toISOString();
    record.updatedAt = now.toISOString();
    await uploadR2Object(reminderKey, Buffer.from(JSON.stringify(record)), 'application/json; charset=utf-8');
    return { skipped: true, completed: true };
  }

  const subscriptionKeys = await listR2ObjectKeys(`${PLANNER_PUSH_PREFIX}${userId}/`);
  if (!subscriptionKeys.length) {
    await deleteR2Object(reminderKey);
    return { skipped: true, unsubscribed: true };
  }

  const sentHashes = new Set(Array.isArray(record.sentSubscriptionHashes) ? record.sentSubscriptionHashes : []);
  let activeSubscriptions = 0;
  let sendFailed = false;
  let sent = 0;
  for (const subscriptionKey of subscriptionKeys) {
    let subscriptionRecord;
    try {
      subscriptionRecord = await readJsonObject(subscriptionKey);
    } catch (error) {
      console.error('Could not read a planner subscription for a step reminder:', error);
      sendFailed = true;
      continue;
    }
    if (
      subscriptionRecord?.userId !== userId
      || typeof subscriptionRecord.endpoint !== 'string'
      || subscriptionRecord.subscription?.endpoint !== subscriptionRecord.endpoint
    ) continue;

    activeSubscriptions += 1;
    const endpointHash = createHash('sha256').update(subscriptionRecord.endpoint).digest('hex');
    if (sentHashes.has(endpointHash)) continue;
    try {
      await webpush.sendNotification(
        subscriptionRecord.subscription,
        JSON.stringify(getPlannerStepReminderPayload(year, step)),
        { TTL: 60 * 60 * 24, urgency: 'normal' }
      );
      sentHashes.add(endpointHash);
      record.sentSubscriptionHashes = [...sentHashes];
      record.updatedAt = now.toISOString();
      await uploadR2Object(reminderKey, Buffer.from(JSON.stringify(record)), 'application/json; charset=utf-8');
      sent += 1;
    } catch (error) {
      if (error.statusCode === 404 || error.statusCode === 410) {
        try {
          await deleteR2Object(subscriptionKey);
          activeSubscriptions -= 1;
        } catch (deleteError) {
          console.error('Could not remove an expired planner subscription:', deleteError);
        }
      } else {
        console.error('Could not send a planner step reminder:', error);
        sendFailed = true;
      }
    }
  }

  if (!activeSubscriptions) {
    await deleteR2Object(reminderKey);
    return { skipped: true, unsubscribed: true };
  }
  if (sendFailed) {
    record.sentSubscriptionHashes = [...sentHashes];
    record.dueAt = new Date(now.getTime() + RETRY_DELAY_MS).toISOString();
    record.updatedAt = now.toISOString();
    await uploadR2Object(reminderKey, Buffer.from(JSON.stringify(record)), 'application/json; charset=utf-8');
    return { sent, retrying: true };
  }

  record.sentSubscriptionHashes = [...sentHashes];
  record.sentAt = now.toISOString();
  record.updatedAt = now.toISOString();
  await uploadR2Object(reminderKey, Buffer.from(JSON.stringify(record)), 'application/json; charset=utf-8');
  return { sent };
}

async function dispatchDueStepReminders(req, res) {
  if (!process.env.CRON_SECRET) {
    return sendPlannerJson(res, 503, { error: 'Planner reminders are not configured.' });
  }
  if (!isAuthorizedCron(req)) return sendPlannerJson(res, 401, { error: 'Unauthorized.' });
  try {
    const vapid = getPlannerVapidConfiguration();
    webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
  } catch (error) {
    console.error('Planner step reminder push configuration is invalid:', error);
    return sendPlannerJson(res, 503, { error: error.message || 'Planner notifications are not configured.' });
  }

  const now = new Date();
  const keys = await listR2ObjectKeys(STEP_REMINDER_PREFIX);
  const result = { checked: 0, sent: 0, expired: 0, skipped: 0, locked: 0 };

  for (const reminderKey of keys) {
    if (!/^planner-step-reminders\/[a-zA-Z0-9_-]{1,128}\/\d{4}\/(life|year|growth)\.json$/.test(reminderKey)) continue;
    result.checked += 1;
    let lockKey;
    try {
      lockKey = await claimReminderLock(reminderKey, now);
      if (!lockKey) {
        result.locked += 1;
        continue;
      }
      const outcome = await sendDueStepReminder(reminderKey, now);
      result.sent += outcome.sent || 0;
      if (outcome.expired) result.expired += 1;
      if (outcome.skipped || outcome.retrying) result.skipped += 1;
    } catch (error) {
      console.error('Could not process a planner step reminder:', error);
      result.skipped += 1;
    } finally {
      if (lockKey) {
        try {
          await deleteR2Object(lockKey);
        } catch (error) {
          console.error('Could not release a planner step reminder lock:', error);
        }
      }
    }
  }

  return sendPlannerJson(res, 200, result);
}

export default async function handler(req, res) {
  if (!isR2Configured()) {
    return sendPlannerJson(res, 503, { error: 'Device notification storage is not configured.' });
  }
  if (req.method === 'GET') return dispatchDueStepReminders(req, res);
  if (!['POST', 'DELETE'].includes(req.method)) {
    return sendPlannerJson(res, 405, { error: 'Method not allowed.' });
  }

  try {
    if (req.method === 'POST') return await scheduleStepReminder(req, res);
    return await cancelStepReminder(req, res);
  } catch (error) {
    console.error('Planner step reminder request failed:', error);
    return sendPlannerJson(res, 503, { error: error.message || 'Could not update planner step reminders.' });
  }
}
