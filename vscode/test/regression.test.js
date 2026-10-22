const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const vm = require('node:vm');
const settings = {};
const vscode = {
  workspace: { getConfiguration: () => ({ get: (key, fallback) => settings[key] ?? fallback }) },
  commands: { executeCommand: async () => {} },
  window: {},
  Range: class { constructor(start, end) { this.start = start; this.end = end; } },
  InlineCompletionItem: class { constructor(text, range) { this.insertText = text; this.range = range; } }
};
const originalLoad = Module._load;
Module._load = function(name, ...args) { return name === 'vscode' ? vscode : originalLoad.call(this, name, ...args); };
const { GhostSanitizer } = require('../dist/ghostSanitizer');
const { AuevAiClient, Provider } = require('../dist/aiClient');
const { AuevChatViewProvider } = require('../dist/chatViewProvider');
const { AuevInlineCompletionProvider } = require('../dist/ghostProvider');
Module._load = originalLoad;

function token() {
  const listeners = new Set();
  return { isCancellationRequested: false, onCancellationRequested(fn) { listeners.add(fn); return { dispose: () => listeners.delete(fn) }; }, cancel() { this.isCancellationRequested = true; for (const fn of listeners) fn(); } };
}
const position = { line: 0, character: 3, translate(line, char) { return { line, character: this.character + char }; } };
function doc() { return { version: 1, getText: () => 'foo', offsetAt: () => 3, lineAt: () => ({ text: 'foo' }) }; }

test('completion sanitizer preserves source escapes, indentation and whitespace', () => {
  const code = '    print("\\n\\t")\n';
  assert.equal(GhostSanitizer.sanitize('', '', code).textToInsert, code);
  assert.equal(GhostSanitizer.sanitize('', '', '```python\n'+code+'```').textToInsert, code.slice(0,-1));
  assert.equal(GhostSanitizer.sanitize('foo', '', 'bar()').charsToDelete, 0);
  assert.equal(GhostSanitizer.sanitize('foo', '', 'foobar()').textToInsert, 'bar()');
  assert.equal(GhostSanitizer.sanitize('', '', '"AKIA1234567890ABCDEF"').textToInsert, '');
});

test('webview script parses and safely renders untrusted content', () => {
  settings.customModels = '<img src=x onerror="alert(1)">';
  const provider = new AuevChatViewProvider({});
  const html = provider._getHtmlForWebview({});
  assert.ok(html.includes('Content-Security-Policy'));
  assert.ok(!html.includes('<img src=x'));
  const script = html.match(/<script[^>]*>([\s\S]*?)<\/script>/)[1];
  new vm.Script(script);
  const formatter = script.match(/function formatMarkdown\(str\) \{[\s\S]*?\n      \}/)[0];
  const format = vm.runInNewContext('('+formatter+')');
  assert.equal(format('<img src=x onerror="x">'), '&lt;img src=x onerror=&quot;x&quot;&gt;');
  assert.equal(format('**bold**'), '<b>bold</b>');
  assert.match(format('[docs](https://example.com)'), /<a href="https:\/\/example.com"/);
  assert.ok(!format('[x](https://example.com/" onclick="evil)').includes(' onclick="'));
  delete settings.customModels;
});

test('external actions wait for webview readiness', async () => {
  const provider = new AuevChatViewProvider({});
  let handler;
  const messages = [];
  await provider.postExternalAction('apiKeyGuide');
  provider.resolveWebviewView({ webview: { onDidReceiveMessage(fn) { handler = fn; }, postMessage(msg) { messages.push(msg); } }, onDidDispose() {} }, {}, token());
  assert.equal(messages.length, 0);
  await handler({ type: 'ready' });
  assert.match(messages[0].message.text, /API Key Setup/);
  assert.equal(provider.pendingActions.length, 0);
});

test('applying fenced code preserves indentation and trailing newline', () => {
  const provider = new AuevChatViewProvider({});
  assert.equal(provider.extractCode('```python\n    return 1\n```'), '    return 1\n');
  assert.equal(provider.extractCode('    return 1\n'), '    return 1\n');
});

test('superseded and cancelled completion requests settle', async () => {
  const old = AuevAiClient.completeGhost;
  AuevAiClient.completeGhost = async () => 'bar()';
  const provider = new AuevInlineCompletionProvider();
  try {
    const first = provider.provideInlineCompletionItems(doc(), position, {}, token());
    const secondToken = token();
    const second = provider.provideInlineCompletionItems(doc(), position, {}, secondToken);
    secondToken.cancel();
    const timeout = new Promise((_, reject) => { const timer = setTimeout(() => reject(Error('request hung')), 1000); timer.unref(); });
    assert.deepEqual(await Promise.race([Promise.all([first, second]), timeout]), [undefined, undefined]);
  } finally { provider.dispose(); AuevAiClient.completeGhost = old; }
});

test('stale document results are discarded', async () => {
  const old = AuevAiClient.completeGhost;
  const document = doc();
  AuevAiClient.completeGhost = async () => { document.version++; return 'bar()'; };
  const provider = new AuevInlineCompletionProvider();
  try { assert.equal(await provider.provideInlineCompletionItems(document, position, {}, token()), undefined); }
  finally { provider.dispose(); AuevAiClient.completeGhost = old; }
});

test('custom Anthropic endpoint uses messages protocol and active model is listed', () => {
  settings.customApiUrl = 'https://example.com/v1/messages/';
  settings.model = 'local-model';
  assert.equal(AuevAiClient.getProvider(), Provider.ANTHROPIC);
  assert.equal(AuevAiClient.resolveEndpoint(settings.customApiUrl, Provider.ANTHROPIC), 'https://example.com/v1/messages');
  assert.ok(AuevAiClient.getAvailableModels().includes('local-model'));
  assert.throws(() => AuevAiClient.resolveEndpoint('file:///tmp/test', Provider.CUSTOM));
  delete settings.customApiUrl; delete settings.model;
});

test('requests support cancellation, HTTP errors and timeouts', async () => {
  const old = global.fetch;
  try {
    global.fetch = async () => ({ ok: false, status: 401, text: async () => 'unauthorized' });
    await assert.rejects(AuevAiClient.request('https://example.com', {}, 100), /401/);
    global.fetch = async (_, init) => new Promise((resolve, reject) => {
      if (init.signal.aborted) return reject(Error('aborted'));
      init.signal.addEventListener('abort', () => reject(Error('aborted')));
    });
    await assert.rejects(AuevAiClient.request('https://example.com', {}, 10), /aborted/);
    const controller = new AbortController(); controller.abort();
    await assert.rejects(AuevAiClient.request('https://example.com', {signal: controller.signal}, 100), /aborted/);
  } finally { global.fetch = old; }
});

test('failed editor edits are reported without false success', async () => {
  let warning = '', success = '';
  vscode.window.activeTextEditor = { selection: {}, edit: async () => false };
  vscode.window.showWarningMessage = text => { warning = text; };
  vscode.window.showInformationMessage = text => { success = text; };
  try {
    await new AuevChatViewProvider({}).applyCodeToEditor('value', 'smart');
    assert.match(warning, /could not be applied/);
    assert.equal(success, '');
  } finally { delete vscode.window.activeTextEditor; }
});

test('chat sends the custom messages protocol with Anthropic headers', async () => {
  settings.customApiUrl = 'https://example.com/v1/messages';
  settings.apiKey = 'test-key';
  const old = global.fetch;
  try {
    global.fetch = async (url, init) => {
      assert.equal(url, settings.customApiUrl);
      assert.equal(init.headers['x-api-key'], 'test-key');
      assert.equal(init.headers.Authorization, undefined);
      const body = JSON.parse(init.body);
      assert.equal(body.messages[0].role, 'user');
      assert.ok(body.system);
      return { ok: true, json: async () => ({ content: [{ text: 'hello' }] }) };
    };
    assert.equal(await AuevAiClient.chat('hello'), 'hello');
  } finally { global.fetch = old; delete settings.customApiUrl; delete settings.apiKey; }
});
