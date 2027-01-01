import process from 'node:process';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

function jsonResponse(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

function parseBody(body) {
  if (typeof body !== 'string') return body || {};
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

function validPinRecord(pin) {
  return pin?.algorithm === 'PBKDF2-SHA256'
    && pin.pinLength === 4
    && Number.isInteger(pin.iterations)
    && pin.iterations >= 100000
    && pin.iterations <= 1000000
    && typeof pin.salt === 'string'
    && typeof pin.hash === 'string';
}

function fromBase64Url(value) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(normalized + '='.repeat((4 - normalized.length % 4) % 4), 'base64');
}

function verifyPin(pin, record) {
  if (!/^\d{4}$/.test(pin) || !validPinRecord(record)) return false;
  const salt = fromBase64Url(record.salt);
  const expected = fromBase64Url(record.hash);
  if (salt.length !== 16 || expected.length !== 32) return false;
  const actual = crypto.pbkdf2Sync(pin, salt, record.iterations, 32, 'sha256');
  return crypto.timingSafeEqual(actual, expected);
}

function hashPin(pin) {
  if (!/^\d{4}$/.test(pin)) throw new Error('A 4-digit PIN is required.');
  const iterations = 220000;
  const salt = crypto.randomBytes(16);
  const hash = crypto.pbkdf2Sync(pin, salt, iterations, 32, 'sha256');
  return {
    algorithm: 'PBKDF2-SHA256',
    iterations,
    pinLength: 4,
    salt: salt.toString('base64url'),
    hash: hash.toString('base64url')
  };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return jsonResponse(res, 405, { error: 'Method not allowed' });
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) return jsonResponse(res, 500, { error: 'Server is not configured for account PINs.' });
  const token = String(req.headers.authorization || req.headers['x-access-token'] || '').replace(/^Bearer\s+/i, '');
  if (!token) return jsonResponse(res, 401, { error: 'Missing access token.' });

  try {
    const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
    const { data: authData, error: authError } = await supabase.auth.getUser(token);
    if (authError || !authData?.user) return jsonResponse(res, 401, { error: 'Invalid or expired access token.' });
    const userId = authData.user.id;
    const body = parseBody(req.body);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return jsonResponse(res, 400, { error: 'Invalid JSON request body.' });

    if (body.action === 'status') {
      const { data, error } = await supabase.from('customer_profiles')
        .select('device_pin_hash')
        .eq('id', userId)
        .maybeSingle();
      if (error) throw error;
      return jsonResponse(res, 200, { hasPin: Boolean(data?.device_pin_hash) });
    }

    if (body.action === 'sync') {
      let pinRecord;
      if (typeof body.pin === 'string') {
        try {
          pinRecord = hashPin(body.pin);
        } catch {
          return jsonResponse(res, 400, { error: 'A valid 4-digit PIN is required.' });
        }
      } else if (validPinRecord(body.pin)) {
        pinRecord = body.pin;
      } else {
        return jsonResponse(res, 400, { error: 'A valid account PIN or PIN record is required.' });
      }
      const { error } = await supabase.from('customer_profiles').upsert({
        id: userId,
        email: authData.user.email || null,
        device_pin_algorithm: pinRecord.algorithm,
        device_pin_iterations: pinRecord.iterations,
        device_pin_length: pinRecord.pinLength,
        device_pin_salt: pinRecord.salt,
        device_pin_hash: pinRecord.hash,
        updated_at: new Date().toISOString()
      }, { onConflict: 'id' });
      if (error) throw error;
      return jsonResponse(res, 200, { synced: true, pin: pinRecord });
    }

    if (body.action === 'verify') {
      const { data, error } = await supabase.from('customer_profiles')
        .select('device_pin_algorithm,device_pin_iterations,device_pin_length,device_pin_salt,device_pin_hash')
        .eq('id', userId)
        .maybeSingle();
      if (error) throw error;
      const pinRecord = data?.device_pin_hash ? {
        algorithm: data.device_pin_algorithm,
        iterations: data.device_pin_iterations,
        pinLength: data.device_pin_length,
        salt: data.device_pin_salt,
        hash: data.device_pin_hash
      } : null;
      if (!pinRecord || !verifyPin(String(body.pin || ''), pinRecord)) {
        return jsonResponse(res, 403, { error: 'That PIN is incorrect.' });
      }
      return jsonResponse(res, 200, { verified: true, pin: pinRecord });
    }

    return jsonResponse(res, 400, { error: 'Unsupported account PIN action.' });
  } catch (error) {
    console.error('Account PIN request failed:', error);
    return jsonResponse(res, 500, { error: 'Account PIN could not be processed.' });
  }
}
