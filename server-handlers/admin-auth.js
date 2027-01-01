import { timingSafeEqual } from 'node:crypto'
import { Buffer } from 'node:buffer'
import process from 'node:process'
import { createClient } from '@supabase/supabase-js'

const getEnv = () => {
  return {
    supabaseUrl: process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL,
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
    adminEmails: (process.env.ADMIN_EMAILS || '')
      .split(',')
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean),
    provisioningSecret: process.env.ADMIN_PROVISIONING_SECRET
  }
}

const jsonResponse = (res, status, body) => {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(body))
}

function validProvisioningSecret(expected, supplied) {
  if (!expected || Buffer.byteLength(expected) < 32 || typeof supplied !== 'string') return false
  const expectedBuffer = Buffer.from(expected)
  const suppliedBuffer = Buffer.from(supplied)
  return expectedBuffer.length === suppliedBuffer.length && timingSafeEqual(expectedBuffer, suppliedBuffer)
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return jsonResponse(res, 405, { error: 'Method not allowed' })

  const { supabaseUrl, serviceRoleKey, adminEmails, provisioningSecret } = getEnv()
  if (!supabaseUrl || !serviceRoleKey || adminEmails.length === 0 || !provisioningSecret || Buffer.byteLength(provisioningSecret) < 32) {
    return jsonResponse(res, 503, { error: 'Admin provisioning is not configured' })
  }

  const suppliedSecret = req.headers['x-admin-provisioning-secret']
  if (!validProvisioningSecret(provisioningSecret, suppliedSecret)) {
    return jsonResponse(res, 401, { error: 'Unauthorized' })
  }

  let requestBody = req.body
  if (typeof requestBody === 'string') {
    try {
      requestBody = JSON.parse(requestBody)
    } catch {
      return jsonResponse(res, 400, { error: 'Invalid JSON body in request' })
    }
  }

  if (!requestBody || typeof requestBody !== 'object' || Array.isArray(requestBody)) {
    return jsonResponse(res, 400, { error: 'Invalid JSON body in request' })
  }

  const { action, email, password } = requestBody
  if (action !== 'ensure-admin') return jsonResponse(res, 400, { error: 'Unsupported action' })
  if (typeof email !== 'string' || typeof password !== 'string') {
    return jsonResponse(res, 400, { error: 'Email and password are required' })
  }

  const normalizedEmail = email.trim().toLowerCase()
  if (normalizedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    return jsonResponse(res, 400, { error: 'A valid email is required' })
  }
  const passwordBytes = Buffer.byteLength(password, 'utf8')
  if (passwordBytes < 12 || passwordBytes > 72) {
    return jsonResponse(res, 400, { error: 'Password must be between 12 and 72 UTF-8 bytes' })
  }
  if (!adminEmails.includes(normalizedEmail)) return jsonResponse(res, 403, { error: 'Email is not authorized for admin access' })

  let supabase
  try {
    supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } })
  } catch (error) {
    console.error('Admin provisioning client initialization failed:', error)
    return jsonResponse(res, 500, { error: 'Unable to initialize admin provisioning' })
  }

  try {
    const { data: usersData, error: listUsersError } = await supabase.auth.admin.listUsers()
    if (listUsersError) throw listUsersError

    const existingUser = usersData?.users?.find((user) => user.email?.toLowerCase() === normalizedEmail)

    if (existingUser) {
      const { error: updateError } = await supabase.auth.admin.updateUserById(existingUser.id, { password })
      if (updateError) throw updateError

      const { error: adminRowError } = await supabase.from('site_admins').upsert({ email: normalizedEmail }, { onConflict: 'email' })
      if (adminRowError) throw adminRowError

      return jsonResponse(res, 200, { ok: true, created: false, email: normalizedEmail })
    }

    const { data: createdData, error: createError } = await supabase.auth.admin.createUser({
      email: normalizedEmail,
      password,
      email_confirm: true,
      user_metadata: { role: 'admin', source: 'dashboard-provision' }
    })
    if (createError) throw createError

    const { error: adminRowError } = await supabase.from('site_admins').upsert({ email: normalizedEmail }, { onConflict: 'email' })
    if (adminRowError) throw adminRowError

    return jsonResponse(res, 200, { ok: true, created: true, userId: createdData.user?.id })
  } catch (err) {
    console.error('Admin account provisioning failed:', err)
    return jsonResponse(res, 500, { error: 'Unable to provision the admin account' })
  }
}
