import {
  createPlannerAdminClient,
  getPlannerUser,
  getPlannerPushObjectKey,
  isMissingPlannerPushObject,
  getPlannerVapidConfiguration,
  parsePlannerBody,
  sendPlannerJson
} from './lib/planner-notifications.js';
import { deleteR2Object, downloadR2Object, isR2Configured, uploadR2Object } from './lib/r2-storage.js';

function validEndpoint(value) {
  if (typeof value !== 'string' || value.length > 2048) return false;
  try {
    const endpoint = new URL(value);
    const host = endpoint.hostname.toLowerCase();
    const supportedPushService = host === 'fcm.googleapis.com'
      || host === 'updates.push.services.mozilla.com'
      || host.endsWith('.push.services.mozilla.com')
      || host === 'web.push.apple.com'
      || host === 'notify.windows.com'
      || host.endsWith('.notify.windows.com');
    return endpoint.protocol === 'https:'
      && !endpoint.username
      && !endpoint.password
      && (!endpoint.port || endpoint.port === '443')
      && supportedPushService;
  } catch {
    return false;
  }
}

function validTimezone(value) {
  if (typeof value !== 'string' || value.length > 100) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export default async function handler(req, res) {
  if (!['GET', 'POST', 'DELETE'].includes(req.method)) {
    return sendPlannerJson(res, 405, { error: 'Method not allowed.' });
  }
  if (!isR2Configured()) {
    return sendPlannerJson(res, 503, { error: 'Device notification storage is not configured.' });
  }

  try {
    const { publicKey } = getPlannerVapidConfiguration();
    const supabase = createPlannerAdminClient();
    const user = await getPlannerUser(req, supabase);
    if (!user) return sendPlannerJson(res, 401, { error: 'Sign in to manage device notifications.' });

    if (req.method === 'GET') {
      const endpoint = req.query?.endpoint;
      if (endpoint !== undefined && !validEndpoint(endpoint)) {
        return sendPlannerJson(res, 400, { error: 'The device notification endpoint is invalid.' });
      }
      let subscribed = false;
      if (endpoint) {
        const key = getPlannerPushObjectKey(user.id, endpoint);
        try {
          const record = JSON.parse((await downloadR2Object(key)).toString('utf8'));
          subscribed = record?.userId === user.id && record?.endpoint === endpoint;
        } catch (error) {
          if (!isMissingPlannerPushObject(error)) {
            console.error('Could not check planner notification subscription:', error);
            return sendPlannerJson(res, 503, { error: 'Could not check device notification settings.' });
          }
        }
      }
      return sendPlannerJson(res, 200, { publicKey, subscribed });
    }

    const body = parsePlannerBody(req.body);
    const endpoint = req.method === 'POST' ? body?.subscription?.endpoint : body?.endpoint;
    if (!validEndpoint(endpoint)) {
      return sendPlannerJson(res, 400, { error: 'A valid device notification endpoint is required.' });
    }

    if (req.method === 'DELETE') {
      try {
        await deleteR2Object(getPlannerPushObjectKey(user.id, endpoint));
      } catch (error) {
        console.error('Could not remove planner notification subscription:', error);
        return sendPlannerJson(res, 503, { error: 'Could not turn off device notifications.' });
      }
      return sendPlannerJson(res, 200, { subscribed: false });
    }

    const subscription = body?.subscription;
    if (!subscription?.keys
      || typeof subscription.keys.p256dh !== 'string'
      || subscription.keys.p256dh.length > 512
      || typeof subscription.keys.auth !== 'string'
      || subscription.keys.auth.length > 512) {
      return sendPlannerJson(res, 400, { error: 'The device notification subscription is incomplete.' });
    }
    if (!validTimezone(body?.timezone)) {
      return sendPlannerJson(res, 400, { error: 'A valid device time zone is required.' });
    }

    const now = new Date().toISOString();
    try {
      await uploadR2Object(getPlannerPushObjectKey(user.id, endpoint), Buffer.from(JSON.stringify({
        userId: user.id,
        endpoint,
        subscription,
        timezone: body.timezone,
        lastReminderDate: null,
        goalReminderDates: {},
        createdAt: now,
        updatedAt: now
      })), 'application/json; charset=utf-8');
    } catch (error) {
      console.error('Could not save planner notification subscription:', error);
      return sendPlannerJson(res, 503, { error: 'Could not enable device notifications.' });
    }
    return sendPlannerJson(res, 200, { subscribed: true });
  } catch (error) {
    console.error('Planner notification setup error:', error);
    return sendPlannerJson(res, 503, { error: error.message || 'Device notifications are not configured.' });
  }
}
