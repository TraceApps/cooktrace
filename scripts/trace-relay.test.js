/**
 * Trace set by environment variables (AI_PROVIDER, AI_API_KEY, AI_MODEL) runs
 * its tools (#117). The chat used to go through /api/ai/chat, which carried
 * only the messages and the system prompt: the model was told about
 * get_pantry but never given it, and answered that it couldn't see the
 * pantry. Now each request goes through /api/ai/relay, which adds the
 * server's key and model, and the tools run in the app as with a personal
 * key (the same relay as NoteTrace).
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import test from 'node:test';

globalThis.BroadcastChannel = undefined;
const client = await import('../src/lib/aiChat.js');
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

// The server's AI routes, mounted on a scratch database (server/db.js opens
// DB_PATH when imported).
let db = null, dir = null, app = null, base = null, ai = null;
const req = createRequire(new URL('../server/package.json', import.meta.url));
let sqlite = true;
try { req('better-sqlite3'); } catch { sqlite = false; /* not built for this Node: the server half skips */ }
if (sqlite) {
  dir = mkdtempSync(join(tmpdir(), 'ct-trace-relay-'));
  process.env.DB_PATH = join(dir, 'test.db');
  db = (await import('../server/db.js')).default;
  ai = await import('../server/routes/ai.js');
  const express = req('express');
  const web = express();
  web.use('/api/ai/relay', express.json({ limit: '12mb' }));
  web.use(express.json());
  web.use('/api/ai', ai.default);
  app = web.listen(0);
  base = `http://127.0.0.1:${app.address().port}`;
}
test.after(() => { app?.close(); try { db?.close(); } catch {} if (dir) rmSync(dir, { recursive: true, force: true }); });

const setServerAi = (cfg) => {
  db.prepare("DELETE FROM app_config WHERE key LIKE 'ai_%'").run();
  const set = db.prepare('INSERT INTO app_config (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries({ ai_enabled: 'true', ai_env_locked: 'true', ...cfg })) set.run(k, v);
};

const PANTRY = [{ id: 1, name: 'Basmati Rice', in_stock: true }];

/**
 * The app's requests go to the test server; the providers' are answered here.
 * Each provider asks for get_pantry once when it has tools, then answers with
 * what the tool returned.
 */
function stub(t) {
  const seen = { app: [], vendor: [] };
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith('/api/')) {
      seen.app.push({ url: u, headers: { ...(init.headers || {}) }, body: init.body });
      return real(base + u, init);
    }
    const body = JSON.parse(init.body || '{}');
    seen.vendor.push({ url: u, headers: { ...(init.headers || {}) }, body });
    let data;
    if (u.includes('anthropic')) {
      const result = body.messages.flatMap(m => Array.isArray(m.content) ? m.content : []).find(b => b.type === 'tool_result');
      data = result
        ? { content: [{ type: 'text', text: `Seen: ${result.content}` }], stop_reason: 'end_turn' }
        : { content: [{ type: 'tool_use', id: 'tu_1', name: 'get_pantry', input: {} }], stop_reason: 'tool_use' };
    } else if (u.includes('generativelanguage')) {
      const result = body.contents.flatMap(c => c.parts).find(p => p.functionResponse);
      data = { candidates: [{ content: { role: 'model', parts: [result
        ? { text: `Seen: ${JSON.stringify(result.functionResponse.response)}` }
        : { functionCall: { name: 'get_pantry', args: {} } }] }, finishReason: 'STOP' }] };
    } else {
      const result = body.messages.find(m => m.role === 'tool');
      data = { choices: [{ index: 0, message: result
        ? { role: 'assistant', content: `Seen: ${result.content}` }
        : { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'get_pantry', arguments: '{}' } }] },
        finish_reason: result ? 'stop' : 'tool_calls' }] };
    }
    return new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  seen.restore = () => { globalThis.fetch = real; client.setToolHandler(null); };
  t.after(seen.restore);
  client.setToolHandler(async (name) => (name === 'get_pantry' ? PANTRY : { error: 'unexpected' }));
  return seen;
}

// What Trace.svelte passes when Trace is set by environment variables: the
// server's provider and model from /env-locks, no key, relay on.
const askTrace = (provider, model, extra = {}) => {
  const steps = [];
  return client.callAI({
    provider, apiKey: '', model, baseUrl: '', relay: true,
    messages: [{ role: 'user', content: "What's in my pantry?" }],
    systemPrompt: 'You are Trace.',
    tools: client.TOOLS,
    onToolResult: (name, result) => steps.push([name, Array.isArray(result) ? result.length : result]),
    ...extra,
  }).then(reply => ({ reply, steps }));
};

test("the reporter's setup (OpenAI, gpt-4o-mini, set by environment variables): Trace reads the pantry", async (t) => {
  if (!db) { t.skip('better-sqlite3 is not built for this Node'); return; }
  setServerAi({ ai_provider: 'openai', ai_api_key: 'sk-server-key', ai_model: 'gpt-4o-mini' });
  const seen = stub(t);
  const { reply, steps } = await askTrace('openai', 'gpt-4o-mini');
  assert.match(reply, /Basmati Rice/);
  assert.deepEqual(steps, [['get_pantry', 1]]);
  // Two rounds, both through the relay, both to OpenAI with the server's key.
  assert.deepEqual(seen.app.map(r => r.url), ['/api/ai/relay', '/api/ai/relay']);
  assert.equal(seen.vendor.length, 2);
  for (const v of seen.vendor) {
    assert.equal(v.url, 'https://api.openai.com/v1/chat/completions');
    assert.equal(v.headers.Authorization, 'Bearer sk-server-key');
    assert.equal(v.body.model, 'gpt-6-luna', 'the replacement OpenAI names');
    assert.equal(v.body.stream, false);
    assert.equal(v.body.tools.length, client.TOOLS.length, 'every tool goes with the request');
  }
  // The key never leaves the server.
  assert.ok(seen.app.every(r => !JSON.stringify(r).includes('sk-server-key')));
});

test('Claude and Gemini set by environment variables run tools the same way', async (t) => {
  if (!db) { t.skip('better-sqlite3 is not built for this Node'); return; }
  for (const [provider, model, url, key] of [
    ['claude', 'claude-haiku-5-5', 'https://api.anthropic.com/v1/messages', (v) => v.headers['x-api-key']],
    ['gemini', 'gemini-3.1-flash-lite', 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent?key=server-key', () => 'server-key'],
  ]) {
    setServerAi({ ai_provider: provider, ai_api_key: 'server-key', ai_model: model });
    const seen = stub(t);
    const { reply, steps } = await askTrace(provider, model);
    assert.match(reply, /Basmati Rice/, provider);
    assert.deepEqual(steps, [['get_pantry', 1]], provider);
    assert.equal(seen.vendor.length, 2, provider);
    for (const v of seen.vendor) {
      assert.equal(v.url, url, provider);
      assert.equal(key(v), 'server-key', provider);
      if (provider === 'claude') assert.equal(v.body.model, model);
    }
    seen.restore();
  }
});

test('an OpenAI-compatible server (AI_PROVIDER=oai-compat) runs tools through the relay', async (t) => {
  if (!db) { t.skip('better-sqlite3 is not built for this Node'); return; }
  setServerAi({ ai_provider: 'oai-compat', ai_base_url: 'http://ollama.example:11434/v1', ai_model: 'qwen3:8b' });
  const seen = stub(t);
  const { reply } = await askTrace('oai-compat', 'qwen3:8b');
  assert.match(reply, /Basmati Rice/);
  assert.ok(seen.vendor.every(v => v.url === 'http://ollama.example:11434/v1/chat/completions' && v.body.model === 'qwen3:8b'));
  assert.ok(seen.vendor.every(v => !v.headers.Authorization), 'no key set, none sent');
});

test('the relay forwards only what the provider takes, with the server\'s model and capped limits', (t) => {
  if (!ai) { t.skip('better-sqlite3 is not built for this Node'); return; }
  const r = ai.relayRequest({ provider: 'openai', apiKey: 'k', model: 'gpt-4o-mini' },
    { model: 'gpt-6-luna', messages: [], tools: [{}], n: 5, user: 'x', stream: true, max_tokens: 10_000_000 });
  assert.equal(r.url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(r.body.model, 'gpt-4o-mini');
  assert.equal(r.body.stream, false);
  assert.ok(r.body.max_tokens <= 100_000 && r.body.max_tokens >= 1);
  assert.equal(r.body.n, undefined);
  assert.equal(r.body.user, undefined);
  const c = ai.relayRequest({ provider: 'claude', apiKey: 'k', model: 'claude-haiku-5-5' }, { model: 'other', messages: [], metadata: {} });
  assert.equal(c.body.model, 'claude-haiku-5-5');
  assert.equal(c.body.metadata, undefined);
  assert.equal(c.headers['x-api-key'], 'k');
});

test('an app that names the model before a rename still gets lookups: the relay adds what the new one needs', (t) => {
  if (!ai) { t.skip('better-sqlite3 is not built for this Node'); return; }
  const tools = [{ type: 'function', function: { name: 'x', parameters: { type: 'object', properties: {} } } }];
  const relay = (cfg, body = {}) => ai.relayRequest({ apiKey: 'k', ...cfg }, { messages: [], tools, ...body }).body;
  assert.equal(relay({ provider: 'openai', model: 'gpt-6-luna' }).reasoning_effort, 'none');
  assert.equal(relay({ provider: 'openai', model: 'gpt-6-luna' }, { tools: [] }).reasoning_effort, undefined, 'only with tools');
  assert.equal(relay({ provider: 'openai', model: 'some-other' }).reasoning_effort, undefined);
  assert.equal(relay({ provider: 'oai-compat', model: 'gpt-6-luna', baseUrl: 'http://ollama.example:11434' }).reasoning_effort, undefined, 'own servers are left alone');
});

test('a server without a key says so, instead of a reply that pretends', async (t) => {
  if (!db) { t.skip('better-sqlite3 is not built for this Node'); return; }
  setServerAi({ ai_provider: 'openai', ai_model: 'gpt-4o-mini' });
  stub(t);
  await assert.rejects(askTrace('openai', 'gpt-4o-mini'), /AI not configured on server/);
});

test('Trace uses the relay when Trace is set by environment variables', () => {
  const trace = read('../src/components/ai/Trace.svelte');
  assert.match(trace, /relay: aiEnvLocked/);
  // The tool-less path only for a server from before the relay.
  assert.equal((trace.match(/callAIProxy\(/g) || []).length, 1);
  assert.match(trace, /if \(e\?\.code !== RELAY_MISSING\) throw e;\s*return callAIProxy\(/);
  assert.match(trace, /\$envLocks\.ai_provider/);
  assert.match(read('../server/index.js'), /router\.use\('\/api\/ai\/relay', express\.json\(\{ limit: '12mb' \}\)\)/);
});

test("only Trace's own tools are relayed, never a provider's built-in ones billed to the server", (t) => {
  if (!ai) { t.skip('better-sqlite3 is not built for this Node'); return; }
  const fn = { type: 'function', function: { name: 'get_pantry', parameters: {} } };
  assert.deepEqual(ai.relayRequest({ provider: 'openai', apiKey: 'k', model: 'm' }, { messages: [], tools: [fn, { type: 'web_search' }] }).body.tools, [fn]);
  const own = { name: 'get_pantry', description: '', input_schema: { type: 'object' } };
  assert.deepEqual(ai.relayRequest({ provider: 'claude', apiKey: 'k', model: 'm' }, { messages: [], tools: [own, { type: 'web_search_20250305', name: 'web_search' }] }).body.tools, [own]);
  const g = ai.relayRequest({ provider: 'gemini', apiKey: 'k', model: 'm' }, { contents: [], tools: [{ functionDeclarations: [{ name: 'get_pantry' }], googleSearch: {} }, { googleSearch: {} }], generationConfig: { maxOutputTokens: 10_000_000 } });
  assert.deepEqual(g.body.tools, [{ functionDeclarations: [{ name: 'get_pantry' }] }]);
  assert.ok(g.body.generationConfig.maxOutputTokens <= 100_000);
  // Nothing left: no empty list (OpenAI refuses one), no tool_choice.
  const none = ai.relayRequest({ provider: 'openai', apiKey: 'k', model: 'm' }, { messages: [], tools: [{ type: 'web_search' }], tool_choice: 'none' }).body;
  assert.equal(none.tools, undefined);
  assert.equal(none.tool_choice, undefined);
});

test("a wrong AI_API_KEY says so, not that you're signed out", async (t) => {
  if (!db) { t.skip('better-sqlite3 is not built for this Node'); return; }
  setServerAi({ ai_provider: 'openai', ai_api_key: 'sk-wrong', ai_model: 'gpt-4o-mini' });
  const seen = stub(t);
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => String(url).includes('api.openai.com')
    ? new Response(JSON.stringify({ error: { message: 'Incorrect API key provided.' } }), { status: 401, headers: { 'Content-Type': 'application/json' } })
    : real(url, init);
  await assert.rejects(askTrace('openai', 'gpt-4o-mini'), (e) => /refused the server's key: Incorrect API key provided\. Check AI_API_KEY/.test(e.message) && !/Not signed in/.test(e.message));
  globalThis.fetch = real;
  seen.restore();
});

test("the server's own refusals keep their words (too many requests, too large)", async (t) => {
  if (!db) { t.skip('better-sqlite3 is not built for this Node'); return; }
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = async () => new Response(JSON.stringify({ error: 'Too many requests. Try again in 12s.' }), { status: 429, headers: { 'Content-Type': 'application/json' } });
  await assert.rejects(askTrace('openai', 'gpt-4o-mini'), /Try again in 12s/);
});

test('a server from before the relay: the app asks the old way', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = async () => new Response('Not found', { status: 404 });
  await assert.rejects(askTrace('openai', 'gpt-4o-mini'), (e) => e.code === client.RELAY_MISSING);
});

test('Settings shows what the server locks: the envLocks store, not a field /api/app-config never had', () => {
  const settings = read('../src/routes/Settings.svelte');
  assert.doesNotMatch(settings, /appConfig\?\.envLocks/);
  assert.match(settings, /\$: envLocks = \$envLocksStore;/);
  assert.match(settings, /<SettingsTrace \{envLocks\} \/>/);
  assert.match(settings, /<SettingsEmail \{envLocks\} \/>/);
  // Recipes read the same missing field for its imports.
  const recipes = read('../src/routes/Recipes.svelte');
  assert.doesNotMatch(recipes, /d\?\.envLocks/);
  assert.match(recipes, /\$: aiEnvLocked = !!\$envLocks\.ai;/);
});
