import process from 'node:process';
import { authenticateAdmin } from './lib/admin-auth.js';
import { buildPazEmailTemplate } from './lib/paz-email-template.js';
import { sendResendEmail } from './lib/resend.js';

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

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return jsonResponse(res, 405, { error: 'Method not allowed.' });

  const auth = await authenticateAdmin(req);
  if (!auth.ok) return jsonResponse(res, auth.status, { error: auth.error });

  const body = parseBody(req.body);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return jsonResponse(res, 400, { error: 'Invalid JSON request body.' });
  }
  const userId = String(body.userId || '').trim();
  const subject = typeof body.subject === 'string' ? body.subject.trim().replace(/[\r\n]+/g, ' ').slice(0, 160) : '';
  const message = typeof body.message === 'string' ? body.message.trim().slice(0, 8000) : '';
  if (!USER_ID_PATTERN.test(userId)) return jsonResponse(res, 400, { error: 'A valid planner account ID is required.' });
  if (!subject) return jsonResponse(res, 400, { error: 'Enter an email subject.' });
  if (!message) return jsonResponse(res, 400, { error: 'Enter a message.' });

  try {
    const { data, error } = await auth.supabase.auth.admin.getUserById(userId);
    if (error) throw error;
    const recipient = data?.user;
    if (!recipient?.email) return jsonResponse(res, 404, { error: 'This planner account does not have an email address.' });

    const name = String(recipient.user_metadata?.full_name || recipient.user_metadata?.name || '').trim().slice(0, 160);
    const safeMessage = message
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => `<p>${escapeHtml(line)}</p>`)
      .join('');
    const html = buildPazEmailTemplate({
      title: 'A private message from PAZ Thriving Tribe',
      eyebrow: 'Personal message',
      intro: name ? `Hello ${escapeHtml(name)},` : 'Hello,',
      accentText: escapeHtml(subject),
      bodyHtml: safeMessage,
      ctaLabel: 'Open your planner',
      ctaUrl: `${(process.env.VITE_APP_URL || 'https://pazthrivingtribe.org').replace(/\/+$/, '')}/planner/`,
      showSecondaryCta: false,
      footerNote: 'This message was sent privately by the PAZ Thriving Tribe team.',
    });

    await sendResendEmail({
      to: recipient.email,
      subject: `${subject} | PAZ Thriving Tribe`,
      html,
      text: `Hello${name ? ` ${name}` : ''},\n\n${message}\n\nPAZ Thriving Tribe`,
    });
    return jsonResponse(res, 200, { sent: true });
  } catch (error) {
    console.error('Private planner email failed:', error);
    return jsonResponse(res, 503, { error: 'Could not send the planner email right now.' });
  }
}
