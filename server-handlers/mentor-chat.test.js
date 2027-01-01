import assert from 'node:assert/strict';
import test from 'node:test';
import handler from './mentor-chat.js';

const invoke = async (handler, body, method = 'POST') => {
  const res = {
    statusCode: 200,
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    end(value) { this.payload = JSON.parse(value); },
  };
  await handler({ method, body }, res);
  return res;
};

test('Mentor Charles handler validates messages and uses Groq with planner context', async (context) => {
    const originalGroqKey = process.env.GROQ_API_KEY;
    const originalOpenAiKey = process.env.OPENAI_API_KEY;
    const originalProvider = process.env.MENTOR_CHAT_PROVIDER;
    context.after(() => {
      if (originalGroqKey === undefined) delete process.env.GROQ_API_KEY;
      else process.env.GROQ_API_KEY = originalGroqKey;
      if (originalOpenAiKey === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = originalOpenAiKey;
      if (originalProvider === undefined) delete process.env.MENTOR_CHAT_PROVIDER;
      else process.env.MENTOR_CHAT_PROVIDER = originalProvider;
    });
    process.env.GROQ_API_KEY = 'test-key';
    delete process.env.OPENAI_API_KEY;
    process.env.MENTOR_CHAT_PROVIDER = 'groq';

    let providerRequest;
    context.mock.method(globalThis, 'fetch', async (url, options) => {
      assert.equal(url, 'https://api.groq.com/openai/v1/chat/completions');
      providerRequest = JSON.parse(options.body);
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Start with one small goal.' } }] }), { status: 200 });
    });

    const response = await invoke(handler, {
      message: 'Help with my plan',
      history: [{ role: 'user', content: 'Prior question' }],
      pageContext: '/planner',
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.payload, { message: 'Start with one small goal.' });
    assert.equal(providerRequest.model, process.env.GROQ_MODEL || 'llama-3.3-70b-versatile');
    assert.match(providerRequest.messages[0].content, /currently using the PAZ personal growth planner/);

    const invalid = await invoke(handler, { message: ' '.repeat(3) });
    assert.equal(invalid.statusCode, 400);
});

test('Mentor Charles handler rejects non-POST requests', async () => {
  const response = await invoke(handler, {}, 'GET');
  assert.equal(response.statusCode, 405);
  assert.equal(response.payload.error, 'Method not allowed.');
});

test('Mentor Charles does not use the paid provider unless explicitly selected', async (context) => {
  const originalGroqKey = process.env.GROQ_API_KEY;
  const originalOpenAiKey = process.env.OPENAI_API_KEY;
  const originalProvider = process.env.MENTOR_CHAT_PROVIDER;
  context.after(() => {
    if (originalGroqKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = originalGroqKey;
    if (originalOpenAiKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalOpenAiKey;
    if (originalProvider === undefined) delete process.env.MENTOR_CHAT_PROVIDER;
    else process.env.MENTOR_CHAT_PROVIDER = originalProvider;
  });
  delete process.env.GROQ_API_KEY;
  process.env.OPENAI_API_KEY = 'paid-key';
  delete process.env.MENTOR_CHAT_PROVIDER;

  const response = await invoke(handler, { message: 'Help me plan' });
  assert.equal(response.statusCode, 503);
});
