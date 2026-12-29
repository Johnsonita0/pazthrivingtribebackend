import process from 'node:process'

const defaultAllowedOrigins = [
  'https://pazthrivingtribe.org',
  'https://www.pazthrivingtribe.org',
  'http://localhost:5173',
  'http://localhost:5174',
]

function getAllowedOrigins() {
  const configuredOrigins = process.env.CORS_ALLOWED_ORIGINS
  const origins = configuredOrigins
    ? configuredOrigins.split(',')
    : defaultAllowedOrigins

  return new Set(origins.map((origin) => origin.trim()).filter(Boolean))
}

export function applyApiSecurityHeaders(req, res, options = {}) {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
  }

  if (options.cors === false) return !req.headers.origin

  const origin = req.headers.origin
  if (!origin) return true

  res.setHeader('Vary', 'Origin')
  if (!getAllowedOrigins().has(origin)) return false

  res.setHeader('Access-Control-Allow-Origin', origin)
  res.setHeader('Access-Control-Allow-Methods', options.methods || 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  res.setHeader('Access-Control-Max-Age', '600')
  return true
}
