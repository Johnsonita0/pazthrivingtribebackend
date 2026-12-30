import process from 'node:process';
import { buildPazEmailTemplate } from './paz-email-template.js';
import { deleteR2Object, isR2Configured, uploadR2ObjectIfAbsent } from './r2-storage.js';
import { sendResendEmail } from './resend.js';

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function appUrl() {
  return (process.env.VITE_APP_URL || 'https://pazthrivingtribe.org').replace(/\/+$/, '');
}

function plannerWelcomeCopy({ type, year, name, theme }) {
  const intro = name ? `Hello ${escapeHtml(name)},` : 'Hello,';
  const isAccountWelcome = type === 'account';
  const title = isAccountWelcome
    ? `Welcome to your ${year} Planner`
    : `Your ${year} Planner is ready`;
  const bodyHtml = isAccountWelcome
    ? `<p>Your personal PAZ Planner for ${year} is ready. Use it to reflect on your life, set meaningful goals, and track your growth throughout the year.</p>`
      + '<p>Your plan is private to your account and will be waiting when you return.</p>'
    : `<p>Your ${year} annual plan has been saved. You can return to your planner at any time to review or update your progress.</p>`
      + (theme ? `<p><strong>Your theme for ${year}:</strong> ${escapeHtml(theme)}</p>` : '');

  return {
    title,
    intro,
    html: buildPazEmailTemplate({
      title,
      eyebrow: isAccountWelcome ? 'Welcome to the PAZ Planner' : `${year} planner saved`,
      intro,
      accentText: isAccountWelcome ? `Your planner year: ${year}` : 'Your progress is ready whenever you are.',
      bodyHtml,
      ctaLabel: 'Open your planner',
      ctaUrl: `${appUrl()}/planner/`,
      showSecondaryCta: false,
      footerNote: 'We are glad to be part of your growth journey.',
    }),
    text: isAccountWelcome
      ? `Welcome to your ${year} PAZ Planner. Your private plan is ready at ${appUrl()}/planner/.`
      : `Your ${year} PAZ Planner has been saved. Open it any time at ${appUrl()}/planner/.`,
  };
}

export async function sendPlannerWelcomeEmail({ user, year, type, theme = '' }) {
  if (!isR2Configured()) throw new Error('Planner email deduplication storage is not configured.');
  if (!['account', 'year'].includes(type)) throw new Error('Invalid planner welcome email type.');
  if (!user?.id || !user.email) throw new Error('The planner account does not have a deliverable email address.');
  if (!Number.isInteger(year) || year < 1900 || year > 2100) throw new Error('Invalid planner year.');

  const markerName = type === 'account' ? 'account' : `year-${year}`;
  const markerKey = `personal-planners/${user.id}/welcome-email/${markerName}.json`;
  const marker = Buffer.from(JSON.stringify({ reservedAt: new Date().toISOString() }), 'utf8');
  const claimed = await uploadR2ObjectIfAbsent(markerKey, marker, 'application/json; charset=utf-8');
  if (!claimed) return { sent: false, alreadySent: true };

  const name = String(user.user_metadata?.full_name || user.user_metadata?.name || '').trim().slice(0, 160);
  const copy = plannerWelcomeCopy({ type, year, name, theme: String(theme || '').trim().slice(0, 160) });
  try {
    await sendResendEmail({
      to: user.email,
      subject: `${copy.title} | PAZ Thriving Tribe`,
      html: copy.html,
      text: copy.text,
    });
    return { sent: true, alreadySent: false };
  } catch (error) {
    try {
      await deleteR2Object(markerKey);
    } catch (cleanupError) {
      console.error('Planner welcome email reservation cleanup failed:', cleanupError);
    }
    throw error;
  }
}
