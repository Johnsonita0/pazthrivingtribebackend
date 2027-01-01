import {
  createPlannerAdminClient,
  getPlannerUser,
  getPushObjectKey,
  isMissingPlannerPushObject,
  isValidPushEndpoint,
  getPlannerVapidConfiguration,
  parsePlannerBody,
  sendPlannerJson
} from './lib/planner-notifications.js';
import { deleteR2Object, downloadR2Object, isR2Configured, uploadR2Object } from './lib/r2-storage.js';

const SHOP_PUSH_PREFIX = 'shop-push-subscriptions/';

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
    if (!user) return sendPlannerJson(res, 401, { error: 'Sign in to manage Shop notifications.' });

    if (req.method === 'GET') {
      const endpoint = req.query?.endpoint;
      if (endpoint !== undefined && !isValidPushEndpoint(endpoint)) {
        return sendPlannerJson(res, 400, { error: 'The device notification endpoint is invalid.' });
      }
      let subscribed = false;
      if (endpoint) {
        try {
          const key = getPushObjectKey(SHOP_PUSH_PREFIX, user.id, endpoint);
          const record = JSON.parse((await downloadR2Object(key)).toString('utf8'));
          subscribed = record?.userId === user.id && record?.endpoint === endpoint;
        } catch (error) {
          if (!isMissingPlannerPushObject(error)) {
            console.error('Could not check Shop notification subscription:', error);
            return sendPlannerJson(res, 503, { error: 'Could not check Shop notification settings.' });
          }
        }
      }
      return sendPlannerJson(res, 200, { publicKey, subscribed });
    }

    const body = parsePlannerBody(req.body);
    const endpoint = req.method === 'POST' ? body?.subscription?.endpoint : body?.endpoint;
    if (!isValidPushEndpoint(endpoint)) {
      return sendPlannerJson(res, 400, { error: 'A valid device notification endpoint is required.' });
    }
    const key = getPushObjectKey(SHOP_PUSH_PREFIX, user.id, endpoint);

    if (req.method === 'DELETE') {
      try {
        await deleteR2Object(key);
      } catch (error) {
        console.error('Could not remove Shop notification subscription:', error);
        return sendPlannerJson(res, 503, { error: 'Could not turn off Shop notifications.' });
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

    const now = new Date().toISOString();
    try {
      await uploadR2Object(key, Buffer.from(JSON.stringify({
        userId: user.id,
        endpoint,
        subscription,
        createdAt: now,
        updatedAt: now
      })), 'application/json; charset=utf-8');
    } catch (error) {
      console.error('Could not save Shop notification subscription:', error);
      return sendPlannerJson(res, 503, { error: 'Could not enable Shop notifications.' });
    }
    return sendPlannerJson(res, 200, { subscribed: true });
  } catch (error) {
    console.error('Shop notification setup error:', error);
    return sendPlannerJson(res, 503, { error: error.message || 'Device notifications are not configured.' });
  }
}
