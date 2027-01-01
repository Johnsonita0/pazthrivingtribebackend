import crypto from 'node:crypto';
import { Buffer } from 'node:buffer';
import process from 'node:process';

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.writeHead(200);
    res.end();
    return;
  }

  if (req.method !== 'POST') {
    res.writeHead(405, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Method not allowed' }));
    return;
  }

  const webhookSecret = process.env.RESEND_WEBHOOK_SECRET;
  const signatureHeader = req.headers['x-resend-signature'] || req.headers['X-Resend-Signature'] || '';
  const authHeader = req.headers.authorization || '';

  if (!webhookSecret) {
    res.writeHead(503, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Webhook authentication is not configured' }));
    return;
  }

  const expected = Buffer.from(webhookSecret);
  const bearerValue = typeof authHeader === 'string' ? authHeader.replace(/^Bearer\s+/i, '') : '';
  const signatureValue = typeof signatureHeader === 'string' ? signatureHeader.trim() : '';
  const bearerBuffer = Buffer.from(bearerValue);
  const signatureBuffer = Buffer.from(signatureValue);
  const isBearerAuthorized = bearerBuffer.length === expected.length && crypto.timingSafeEqual(bearerBuffer, expected);
  const isSignatureAuthorized = signatureBuffer.length === expected.length && crypto.timingSafeEqual(signatureBuffer, expected);
  if (!isBearerAuthorized && !isSignatureAuthorized) {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Unauthorized webhook request' }));
    return;
  }

  let payload = req.body;
  if (typeof payload === 'string') {
    try {
      payload = JSON.parse(payload);
    } catch {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Invalid JSON payload' }));
      return;
    }
  }

  const events = Array.isArray(payload) ? payload : payload && typeof payload === 'object' && Array.isArray(payload.data) ? payload.data : [payload];

  const sanitizedEvents = events.map((event, index) => {
    const eventData = event && typeof event === 'object' ? event : { raw: event };
    return {
      index,
      type: eventData.type || eventData.event || eventData.event_type || 'unknown',
      id: eventData.id || eventData.message_id || eventData.messageId || null,
      email: eventData.email || eventData.recipient || null,
      status: eventData.status || eventData.state || null,
      created_at: eventData.created_at || eventData.createdAt || new Date().toISOString(),
      raw: eventData
    };
  });

  console.log('Resend webhook received:', JSON.stringify(sanitizedEvents, null, 2));

  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({
    success: true,
    received: sanitizedEvents.length,
    events: sanitizedEvents
  }));
}
