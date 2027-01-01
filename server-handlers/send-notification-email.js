import process from 'node:process'
import { sendResendEmail } from './lib/resend.js';
import { buildPazEmailTemplate } from './lib/paz-email-template.js';

function isRealProductDownloadUrl(value) {
  if (typeof value !== 'string') return false;

  const trimmed = value.trim();
  if (!trimmed) return false;

  return !/^(https?:\/\/)?(www\.)?example\.com(\/|$)/i.test(trimmed);
}

function sendJson(res, statusCode, payload) {
  if (typeof res.status === 'function') {
    return res.status(statusCode).json(payload);
  }

  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(payload));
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
  if (req.method === 'OPTIONS') {
    return sendJson(res, 200, { ok: true });
  }

  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  const body = req.body || {};
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return sendJson(res, 400, { error: 'Invalid request body' });
  }
  const allowedFields = new Set(['email', 'service', 'timestamp']);
  if (Object.keys(body).some((field) => !allowedFields.has(field))) {
    return sendJson(res, 400, { error: 'Unsupported notification request' });
  }
  const { email, service, message, productMessage, customMessage, attachmentName, customerName, orderNumber, itemSummary, productFileUrl, fileUrl, productName, itemName, paymentReference, reference } = body;
  const rawAttachments = Array.isArray(body?.attachments)
    ? body.attachments
    : Array.isArray(body?.productAttachments)
      ? body.productAttachments
      : [];

  if (typeof email !== 'string' || typeof service !== 'string') {
    return sendJson(res, 400, { error: 'Missing required fields' });
  }

  try {
    const emailRegex = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
    const cleanEmail = email.trim().toLowerCase();
    const cleanService = service.trim();
    if (cleanEmail.length > 254 || !emailRegex.test(cleanEmail)) {
      return sendJson(res, 400, { error: 'Invalid email address' });
    }
    if (!cleanService || cleanService.length > 120 || /[\r\n]/.test(cleanService) || /\b(order|purchase|checkout|shop)\b/i.test(cleanService) || cleanService.toLowerCase().includes('delivery')) {
      return sendJson(res, 400, { error: 'Invalid notification request' });
    }

    const supabaseUrl = process.env.VITE_SUPABASE_URL;
    const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY;

    if (!supabaseUrl || !supabaseAnonKey) {
      return sendJson(res, 503, { error: 'Notification service is not configured' });
    }
    const subscriptionResponse = await fetch(`${supabaseUrl}/rest/v1/service_notifications`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${supabaseAnonKey}`
      },
      body: JSON.stringify({
        email: cleanEmail,
        service: cleanService,
        status: 'active',
        created_at: new Date().toISOString()
      })
    });
    if (!subscriptionResponse.ok) {
      console.error('Notification subscription storage failed with HTTP status:', subscriptionResponse.status);
      return sendJson(res, 503, { error: 'Could not save your notification request' });
    }

    const deliveryMessage = (productMessage || customMessage || message || '').toString().trim();
    const itemList = itemSummary ? `<p><strong>Order items:</strong><br>${String(itemSummary).replace(/\n/g, '<br>')}</p>` : '';
    const resolvedCustomerName = (customerName || '').toString().trim() || 'there';
    const orderProductDownloadUrl = [productFileUrl, fileUrl, body?.downloadUrl, body?.productUrl].find((value) => isRealProductDownloadUrl(value)) || '';
    const resolvedProductName = (productName || itemName || 'your product').toString().trim() || 'your product';
    const resolvedAttachmentName = String(attachmentName || resolvedProductName || 'product-file.pdf').trim() || 'product-file.pdf';
    const hasCompletedOrderSignal = false;
    const adminRecipients = [];
    const customerRecipients = Array.from(new Set([cleanEmail].filter(Boolean)));
    const productAttachmentFilename = resolvedAttachmentName.includes('.') ? resolvedAttachmentName : `${resolvedProductName.replace(/\s+/g, '-').toLowerCase()}.pdf`;
    const orderReceiptSubject = 'You are on the PAZ notification list';
    const productReadySubject = orderReceiptSubject;
    const orderNotificationSubject = orderReceiptSubject;
    const subjectLine = orderReceiptSubject;

    const customerReceiptHTML = buildPazEmailTemplate({
      title: orderReceiptSubject,
      eyebrow: 'Order update',
      intro: `Hi ${resolvedCustomerName},`,
      accentText: `Thanks for asking to be notified about ${escapeHtml(cleanService)}.`,
      bodyHtml: `
        <p>We’ll email you when ${escapeHtml(cleanService)} becomes available.</p>
      `,
      productDownloadUrl: '',
      productName: resolvedProductName,
      ctaLabel: 'Book for a session',
      ctaUrl: `${process.env.VITE_APP_URL || 'https://pazthrivingtribe.org'}/book-session`,
      secondaryCtaLabel: 'Apply for a session',
      secondaryCtaUrl: `${process.env.VITE_APP_URL || 'https://pazthrivingtribe.org'}/teens_reg`,
      footerNote: 'You requested an availability notification from PAZ Thriving Tribe.'
    });

    const productReadyEmailHTML = buildPazEmailTemplate({
      title: productReadySubject,
      eyebrow: 'Order update',
      intro: `Hi ${resolvedCustomerName},`,
      accentText: deliveryMessage || 'Your package is ready to download.',
      bodyHtml: `
        <p><strong>Your product is ready.</strong></p>
        <p>${(deliveryMessage || 'Thank you for choosing PAZ Thriving Tribe.').replace(/\n/g, '<br>')}</p>
        ${itemList || '<p><strong>Order status:</strong> Your payment has been confirmed and your download is ready.</p>'}
        ${orderNumber ? `<p><strong>Order number:</strong> ${orderNumber}</p>` : ''}
        ${orderProductDownloadUrl ? `<p><strong>Download link:</strong> <a href="${orderProductDownloadUrl}" style="color:#123d35;font-weight:700;">Open product file</a></p>` : ''}
        ${resolvedAttachmentName ? `<p><strong>Product file:</strong> ${resolvedAttachmentName}</p>` : ''}
        <p><strong>Customer email:</strong> ${escapeHtml(cleanEmail)}</p>
      `,
      productDownloadUrl: orderProductDownloadUrl,
      productName: resolvedProductName,
      ctaLabel: orderProductDownloadUrl ? 'Download product' : 'Apply for a session',
      ctaUrl: orderProductDownloadUrl || `${process.env.VITE_APP_URL || 'https://pazthrivingtribe.org'}/teens_reg`,
      secondaryCtaLabel: 'Book for a session',
      secondaryCtaUrl: `${process.env.VITE_APP_URL || 'https://pazthrivingtribe.org'}/book-session`,
      footerNote: 'Your product has been released by PAZ Thriving Tribe.'
    });

    const adminDashboardUrl = `${process.env.VITE_APP_URL || 'https://pazthrivingtribe.org'}/admin`;
    const adminEmailHTML = buildPazEmailTemplate({
      title: orderNotificationSubject,
      eyebrow: 'Admin notification',
      intro: `Hello PAZ team,`,
      accentText: `A new order was placed and needs attention.`,
      bodyHtml: `
        <p><strong>New order alert:</strong> A customer has placed an order and payment confirmation is required.</p>
        ${itemList || '<p><strong>Order status:</strong> Customer order has been created and is awaiting admin review.</p>'}
        ${orderNumber ? `<p><strong>Order number:</strong> ${orderNumber}</p>` : ''}
        <p><strong>Customer name:</strong> ${resolvedCustomerName}</p>
        <p><strong>Customer email:</strong> ${escapeHtml(cleanEmail)}</p>
        <p><strong>Action required:</strong> Please confirm payment in the dashboard, then send the product delivery email with the downloadable file attached.</p>
      `,
      productDownloadUrl: '',
      productName: resolvedProductName,
      ctaLabel: 'View order in dashboard',
      ctaUrl: adminDashboardUrl,
      showSecondaryCta: true,
      secondaryCtaLabel: 'Payment history',
      secondaryCtaUrl: `${process.env.VITE_APP_URL || 'https://pazthrivingtribe.org'}/dashboard?view=payment-history${(paymentReference || reference) ? `&reference=${encodeURIComponent(paymentReference || reference)}` : ''}`,
      footerNote: 'This is an internal order notification for PAZ Thriving Tribe.'
    });

    const normalizedAttachmentList = rawAttachments
      .filter((entry) => entry && (entry.url || entry.content || entry.filename))
      .map((entry) => {
        if (entry.url && entry.filename) return { filename: entry.filename, url: entry.url };
        if (entry.content && entry.filename) return { filename: entry.filename, content: String(entry.content) };
        if (typeof entry === 'string' && isRealProductDownloadUrl(entry)) return { filename: productAttachmentFilename, url: entry };
        return null;
      })
      .filter(Boolean);

    const attachments = normalizedAttachmentList.length
      ? normalizedAttachmentList
      : isRealProductDownloadUrl(orderProductDownloadUrl)
        ? [{
            filename: productAttachmentFilename,
            url: orderProductDownloadUrl
          }]
        : [];

    if (String(service).toLowerCase().includes('product delivery') || String(service).toLowerCase().includes('delivery')) {
      await sendResendEmail({
        to: customerRecipients,
        subject: productReadySubject,
        html: productReadyEmailHTML,
        text: `Your PAZ product is ready to download. Please use the attached file or download link in the email.`,
        from: process.env.RESEND_FROM_EMAIL || 'notifications@pazthrivingtribe.org',
        attachments
      });

      console.log(`✓ Product-ready email sent to: ${customerRecipients.join(', ')}`);
    } else if (hasCompletedOrderSignal && adminRecipients.length) {
      await sendResendEmail({
        to: adminRecipients,
        subject: orderNotificationSubject,
        html: adminEmailHTML,
        text: `New PAZ order received. Customer: ${cleanEmail}. Please review and confirm payment before sending the product email.`,
        from: process.env.RESEND_FROM_EMAIL || 'notifications@pazthrivingtribe.org'
      });

      await sendResendEmail({
        to: customerRecipients,
        subject: orderReceiptSubject,
        html: customerReceiptHTML,
        text: `Your PAZ order has been received. We will send your product download email once payment is confirmed by admin.`,
        from: process.env.RESEND_FROM_EMAIL || 'notifications@pazthrivingtribe.org',
        attachments: []
      });

      console.log(`✓ Admin order notification sent to: ${adminRecipients.join(', ')}`);
      console.log(`✓ Customer order confirmation sent to: ${customerRecipients.join(', ')}`);
    } else {
      if (adminRecipients.length) {
        await sendResendEmail({
          to: adminRecipients,
          subject: `New notification request — ${service}`,
          html: `<p>A visitor requested an email notification from the PAZ portal.</p><p><strong>Email:</strong> ${cleanEmail}</p><p><strong>Service:</strong> ${String(service).replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`,
          text: `New PAZ notification request. Email: ${cleanEmail}. Service: ${service}`,
          from: process.env.RESEND_FROM_EMAIL || 'notifications@pazthrivingtribe.org'
        });
      }
      await sendResendEmail({
        to: cleanEmail,
        subject: orderReceiptSubject,
        html: customerReceiptHTML,
        text: `PAZ Thriving Tribe\n\nWe'll email you when ${cleanService} becomes available.`,
        from: process.env.RESEND_FROM_EMAIL || 'notifications@pazthrivingtribe.org',
        attachments
      });

      console.log(`✓ Receipt email sent to: ${cleanEmail}`);
    }

    return sendJson(res, 200, {
      success: true,
      subject: subjectLine,
      message: 'Thank you for subscribing! Check your email for confirmation.',
      data: {
        email: cleanEmail,
        service: cleanService,
        subject: subjectLine,
        subscribedAt: new Date().toISOString()
      }
    });
  } catch (error) {
    console.error('Error processing notification:', error);
    return sendJson(res, 500, {
      error: 'The product email could not be sent.',
      message: 'Please try again later.'
    });
  }
}
