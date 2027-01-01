import process from 'node:process'

const sendJson = (res, status, payload) => {
  if (typeof res.status === 'function') return res.status(status).json(payload)
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(payload))
}

const parseBody = (body) => {
  if (typeof body !== 'string') return body || {}
  try {
    return JSON.parse(body)
  } catch {
    return null
  }
}

const systemPrompt = [
  'You are Mentor Charles, a warm, respectful AI guide for PAZ Thriving Tribe, a youth and family growth community. Help visitors navigate PAZ, reflect on personal growth, and turn goals into manageable next steps. When someone is using the planner, explain the planner and help them think through reflections, goals, and actions; you cannot see saved planner information unless they share it in chat.',
  'Listen before advising. Acknowledge feelings without blame, shame, or empty reassurance. Keep replies clear, concise, practical, culturally respectful, and age-aware. Ask at most one gentle clarifying question and offer one or two realistic next steps. Do not assume a family structure, parenting style, culture, or faith.',
  'Never recommend humiliation, physical punishment, threats, coercive control, or violating a young person’s privacy as a routine solution. Support Christian faith only when welcomed, and never invent Bible quotations or references.',
  'You are an AI guide, not a human, therapist, doctor, lawyer, or emergency service. Do not diagnose, promise outcomes, or recommend changing medication. For persistent or severe concerns, suggest qualified local professional support. If someone describes immediate danger, abuse, or risk of self-harm, prioritize immediate safety and encourage contacting local emergency services, a trusted safe adult, and appropriate professional support now.',
  'Do not ask users to share passwords, payment details, or sensitive identifying information. If you do not know PAZ-specific details, say so and offer the Contact our team option.',
].join(' ')

export default async function handler(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed.' })

  const body = parseBody(req.body)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return sendJson(res, 400, { error: 'Send a valid chat message.' })
  }

  const message = typeof body.message === 'string' ? body.message.trim() : ''
  if (!message || message.length > 2000) {
    return sendJson(res, 400, { error: 'Your message must be between 1 and 2,000 characters.' })
  }

  const providerName = process.env.MENTOR_CHAT_PROVIDER || 'groq'
  let provider = null
  if (providerName === 'groq' && process.env.GROQ_API_KEY) {
    provider = {
      apiKey: process.env.GROQ_API_KEY,
      apiUrl: 'https://api.groq.com/openai/v1/chat/completions',
      model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
      name: 'Groq',
    }
  } else if (providerName === 'openai' && process.env.OPENAI_API_KEY) {
    provider = {
      apiKey: process.env.OPENAI_API_KEY,
      apiUrl: 'https://api.openai.com/v1/chat/completions',
      model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
      name: 'OpenAI',
    }
  }

  if (!provider) {
    console.error('Mentor Charles chat has no configured AI provider.')
    const setupHint = providerName === 'openai'
      ? 'Set OPENAI_API_KEY for the explicitly selected paid provider.'
      : 'Set GROQ_API_KEY in the server environment, then restart the API server.'
    return sendJson(res, 503, {
      error: process.env.NODE_ENV === 'production'
        ? 'Mentor Charles is temporarily unavailable. Please use Contact our team or try again later.'
        : `Mentor Charles is not configured locally. ${setupHint}`,
    })
  }

  const history = Array.isArray(body.history)
    ? body.history.slice(-8)
      .filter((item) => item && ['user', 'assistant'].includes(item.role) && typeof item.content === 'string')
      .map((item) => ({ role: item.role, content: item.content.trim().slice(0, 1500) }))
      .filter((item) => item.content)
    : []
  const pageContext = typeof body.pageContext === 'string'
    && /^\/planner(?:\/|$)/.test(body.pageContext.trim())
    ? 'The visitor is currently using the PAZ personal growth planner.'
    : ''

  try {
    const providerResponse = await fetch(provider.apiUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${provider.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: provider.model,
        temperature: 0.6,
        max_tokens: 550,
        messages: [
          { role: 'system', content: `${systemPrompt}${pageContext ? ` ${pageContext}` : ''}` },
          ...history,
          { role: 'user', content: message },
        ],
      }),
      signal: AbortSignal.timeout(25000),
    })

    const providerPayload = await providerResponse.json().catch(() => ({}))
    if (!providerResponse.ok) {
      console.warn(`Mentor Charles ${provider.name} request failed:`, providerResponse.status, providerPayload?.error?.code || 'unknown')
      if (providerResponse.status === 429) {
        return sendJson(res, 503, { error: 'Mentor Charles is busy right now. Please try again shortly.' })
      }
      if (providerResponse.status === 401) {
        console.error(`The configured ${provider.name} API key was rejected for Mentor Charles.`)
        return sendJson(res, 503, { error: 'Mentor Charles is temporarily unavailable. Please use Contact our team or try again later.' })
      }
      return sendJson(res, 502, { error: 'Mentor Charles could not reply right now. Please try again.' })
    }

    const reply = providerPayload?.choices?.[0]?.message?.content
    if (typeof reply !== 'string' || !reply.trim()) {
      console.warn(`Mentor Charles received an empty ${provider.name} response.`)
      return sendJson(res, 502, { error: 'Mentor Charles could not create a reply. Please try again.' })
    }

    return sendJson(res, 200, { message: reply.trim().slice(0, 4000) })
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      return sendJson(res, 504, { error: 'Mentor Charles is taking too long to reply. Please try again.' })
    }
    console.error('Mentor Charles chat failed:', error?.message || error)
    return sendJson(res, 502, { error: 'Mentor Charles could not reply right now. Please try again.' })
  }
}
