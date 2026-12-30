import { timingSafeEqual } from 'node:crypto';
import * as webpush from 'web-push';
import {
  isMissingPlannerPushObject,
  getPlannerVapidConfiguration,
  sendPlannerJson
} from './lib/planner-notifications.js';
import { collectDuePlannerItems } from './lib/planner-reminder-items.js';
import { deleteR2Object, downloadR2Object, isR2Configured, listR2ObjectKeys, uploadR2Object } from './lib/r2-storage.js';

function isAuthorizedCron(req) {
  const secret = process.env.CRON_SECRET;
  const authorization = String(req.headers.authorization || '');
  if (!secret || !authorization.startsWith('Bearer ')) return false;
  const supplied = Buffer.from(authorization.slice(7));
  const expected = Buffer.from(secret);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function getLocalDateTime(timezone, now) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return {
    date: `${values.year}-${values.month}-${values.day}`,
    weekday: values.weekday,
    hour: Number(values.hour)
  };
}

async function loadUserPlannerPlans(userId) {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(userId)) {
    throw new Error('A planner notification subscription has an invalid user ID.');
  }

  const prefix = `personal-planners/${userId}/`;
  const keys = await listR2ObjectKeys(prefix);
  const plans = [];

  for (const key of keys) {
    const match = key.match(/^personal-planners\/([^/]+)\/(\d{4})\.json$/);
    if (!match || match[1] !== userId) continue;

    let contents;
    try {
      contents = await downloadR2Object(key);
    } catch (error) {
      if (!isMissingPlannerPushObject(error)) {
        console.error('Could not read a saved planner for a device reminder:', error);
      }
      continue;
    }

    let planner;
    try {
      planner = JSON.parse(contents.toString('utf8'));
    } catch (error) {
      console.error('A saved planner for a device reminder contains invalid JSON:', error);
      continue;
    }
    if (!planner || typeof planner !== 'object' || Array.isArray(planner)) {
      console.error('A saved planner for a device reminder has an invalid format.');
      continue;
    }
    plans.push({ planner, year: match[2] });
  }

  return plans;
}

function getReminderMessage(items, weeklyReminderDue, localDate) {
  if (!items.length) {
    return {
      title: 'A moment for your growth plan',
      body: 'Take a few minutes to reflect on this week and your next step.'
    };
  }

  let body;
  if (items.length === 1) {
    const item = items[0];
    body = item.dueDate === localDate
      ? `Your estimated date for “${item.label}” is today. Check in and update its status in My Growth.`
      : `“${item.label}” is past its estimated date. Check in and update its status in My Growth.`;
  } else {
    body = `${items.length} goals or milestones have reached their estimated dates. Check in and update their statuses in My Growth.`;
  }
  if (weeklyReminderDue) body += ' This is also your weekly check-in.';
  return { title: 'Time to check in on your growth plan', body };
}

export default async function handler(req, res) {
  if (req.method !== 'GET') return sendPlannerJson(res, 405, { error: 'Method not allowed.' });
  if (!process.env.CRON_SECRET) {
    return sendPlannerJson(res, 503, { error: 'Planner reminders are not configured.' });
  }
  if (!isAuthorizedCron(req)) return sendPlannerJson(res, 401, { error: 'Unauthorized.' });
  if (!isR2Configured()) return sendPlannerJson(res, 503, { error: 'Device notification storage is not configured.' });

  const scheduledHour = Number(req.query?.hour);
  if (!Number.isInteger(scheduledHour) || scheduledHour < 0 || scheduledHour > 23) {
    return sendPlannerJson(res, 400, { error: 'A valid scheduled UTC hour is required.' });
  }
  if (new Date().getUTCHours() !== scheduledHour) {
    return sendPlannerJson(res, 200, { sent: 0, skipped: true });
  }

  try {
    const vapid = getPlannerVapidConfiguration();
    webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
    const now = new Date();
    const subscriptionKeys = await listR2ObjectKeys('planner-push-subscriptions/');
    const plannerPlansByUser = new Map();
    let sent = 0;
    let reminders = 0;
    let removed = 0;

    for (const key of subscriptionKeys) {
      let record;
      try {
        record = JSON.parse((await downloadR2Object(key)).toString('utf8'));
      } catch (error) {
        if (isMissingPlannerPushObject(error)) continue;
        console.error('Could not read a planner notification subscription:', error);
        continue;
      }

      let localTime;
      try {
        localTime = getLocalDateTime(record.timezone, now);
      } catch (error) {
        console.error('A planner notification has an invalid time zone:', error);
        continue;
      }
      if (localTime.hour !== 9) continue;

      const weeklyReminderDue = localTime.weekday === 'Mon' && record.lastReminderDate !== localTime.date;
      let dueItems = [];
      if (record.userId) {
        try {
          let plansPromise = plannerPlansByUser.get(record.userId);
          if (!plansPromise) {
            plansPromise = loadUserPlannerPlans(record.userId);
            plannerPlansByUser.set(record.userId, plansPromise);
          }
          const plans = await plansPromise;
          dueItems = plans.flatMap(({ planner, year }) => collectDuePlannerItems(
            planner,
            year,
            localTime.date,
            record.goalReminderDates
          ));
        } catch (error) {
          console.error('Could not check saved planner deadlines for device notifications:', error);
        }
      }
      if (!weeklyReminderDue && !dueItems.length) continue;

      const previousReminderDate = record.lastReminderDate;
      const previousGoalReminderDates = record.goalReminderDates;
      const nextGoalReminderDates = {
        ...(previousGoalReminderDates && typeof previousGoalReminderDates === 'object' && !Array.isArray(previousGoalReminderDates)
          ? previousGoalReminderDates
          : {}),
        ...Object.fromEntries(dueItems.map((item) => [item.key, localTime.date]))
      };
      if (weeklyReminderDue) record.lastReminderDate = localTime.date;
      record.goalReminderDates = nextGoalReminderDates;
      record.updatedAt = now.toISOString();
      try {
        await uploadR2Object(key, Buffer.from(JSON.stringify(record)), 'application/json; charset=utf-8');
      } catch (error) {
        console.error('Could not claim a planner reminder:', error);
        continue;
      }

      try {
        const message = getReminderMessage(dueItems, weeklyReminderDue, localTime.date);
        await webpush.sendNotification(record.subscription, JSON.stringify({
          ...message,
          url: '/planner/',
          tag: 'paz-planner-growth-reminder'
        }), { TTL: 60 * 60 * 24, urgency: 'normal' });
        sent += 1;
        reminders += dueItems.length;
      } catch (error) {
        if (error.statusCode === 404 || error.statusCode === 410) {
          try {
            await deleteR2Object(key);
            removed += 1;
          } catch (deleteError) {
            console.error('Could not remove an expired planner notification:', deleteError);
          }
        } else {
          console.error('Could not send planner reminder:', error);
          try {
            record.lastReminderDate = previousReminderDate;
            if (previousGoalReminderDates === undefined) delete record.goalReminderDates;
            else record.goalReminderDates = previousGoalReminderDates;
            record.updatedAt = now.toISOString();
            await uploadR2Object(key, Buffer.from(JSON.stringify(record)), 'application/json; charset=utf-8');
          } catch (releaseError) {
            console.error('Could not release a failed planner reminder:', releaseError);
          }
        }
      }
    }

    return sendPlannerJson(res, 200, { sent, reminders, removed });
  } catch (error) {
    console.error('Planner reminder dispatch failed:', error);
    return sendPlannerJson(res, 503, { error: error.message || 'Could not send planner reminders.' });
  }
}
