import * as webpush from 'web-push';
import {
  getPlannerVapidConfiguration,
  getPushObjectKey,
  isMissingPlannerPushObject
} from './planner-notifications.js';
import { deleteR2Object, downloadR2Object, isR2Configured, listR2ObjectKeys } from './r2-storage.js';

const SHOP_PUSH_PREFIX = 'shop-push-subscriptions/active-device/';

async function sendShopBrowserPush(customerId, { title, body, conversationId }) {
  if (!customerId || !isR2Configured()) return false;
  const keys = await listR2ObjectKeys(SHOP_PUSH_PREFIX);
  if (!keys.length) return false;

  const vapid = getPlannerVapidConfiguration();
  webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
  let sent = false;
  for (const key of keys) {
    let record;
    try {
      record = JSON.parse((await downloadR2Object(key)).toString('utf8'));
    } catch (error) {
      if (isMissingPlannerPushObject(error)) continue;
      throw error;
    }
    if (record?.userId !== customerId || !record.subscription) continue;
    try {
      await webpush.sendNotification(record.subscription, JSON.stringify({
        title,
        body,
        url: '/shop/?notification=product-chat',
        data: { type: 'product-chat', conversationId }
      }));
      sent = true;
    } catch (error) {
      if (error.statusCode === 404 || error.statusCode === 410) {
        await deleteR2Object(key);
        continue;
      }
      throw error;
    }
  }
  return sent;
}

export async function sendCustomerChatPush(supabase, { customerId, title, body, conversationId }) {
  if (!customerId) return { sent: false, reason: 'not-account-linked' };
  const { data: profile, error } = await supabase.from('customer_profiles')
    .select('expo_push_token')
    .eq('id', customerId)
    .maybeSingle();
  if (error) throw error;
  const token = profile?.expo_push_token;
  const tasks = [];
  if (token) {
    tasks.push((async () => {
      const response = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          ...(process.env.EXPO_ACCESS_TOKEN ? { Authorization: `Bearer ${process.env.EXPO_ACCESS_TOKEN}` } : {})
        },
        body: JSON.stringify({
          to: token,
          sound: 'default',
          title,
          body,
          data: { type: 'product-chat', conversationId }
        })
      });
      const result = await response.json();
      const tickets = Array.isArray(result?.data) ? result.data : [result?.data];
      const failedTicket = tickets.find((ticket) => ticket?.status === 'error');
      if (!response.ok || failedTicket) {
        throw new Error(failedTicket?.message || result?.errors?.[0]?.message || `Expo push returned HTTP ${response.status}.`);
      }
      return true;
    })());
  }

  tasks.push(sendShopBrowserPush(customerId, { title, body, conversationId }));
  const results = await Promise.allSettled(tasks);
  const failures = results
    .filter((result) => result.status === 'rejected')
    .map((result) => result.reason?.message || String(result.reason));
  if (failures.length) throw new Error(failures.join(' | '));
  return { sent: results.some((result) => result.status === 'fulfilled' && result.value) };
}
