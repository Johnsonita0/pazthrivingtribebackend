import { createClient } from '@supabase/supabase-js'

const getEnv = () => ({
    supabaseUrl: process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL,
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
})

const jsonResponse = (res, status, body) => {
    res.statusCode = status
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'no-store')
    res.end(JSON.stringify(body))
}

export default async function handler(req, res) {
    const { supabaseUrl, serviceRoleKey } = getEnv()
    if (req.method !== 'GET') {
        return jsonResponse(res, 405, { status: 'error', error: 'Method not allowed', allowed: ['GET'] })
    }

    if (!supabaseUrl || !serviceRoleKey) {
        return jsonResponse(res, 503, {
            status: 'error',
            error: 'Health check unavailable'
        })
    }

    let supabase
    try {
        supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } })
    } catch (error) {
        console.error('Health check client initialization failed:', error)
        return jsonResponse(res, 503, { status: 'error', error: 'Health check unavailable' })
    }

    try {
        const { error } = await supabase.from('site_admins').select('id').limit(1)
        if (error) {
            console.error('Health check query failed:', error)
            return jsonResponse(res, 503, { status: 'error', error: 'Health check unavailable' })
        }

        return jsonResponse(res, 200, { status: 'ok' })
    } catch (error) {
        console.error('Health check failed:', error)
        return jsonResponse(res, 503, { status: 'error', error: 'Health check unavailable' })
    }
}
