"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuevChatViewProvider = void 0;
const vscode = __importStar(require("vscode"));
const crypto_1 = require("crypto");
const aiClient_1 = require("./aiClient");
class AuevChatViewProvider {
    _extensionUri;
    static viewType = "auev.chatView";
    _view;
    ready = false;
    pendingActions = [];
    busy = false;
    constructor(_extensionUri) {
        this._extensionUri = _extensionUri;
    }
    resolveWebviewView(webviewView, context, _token) {
        this._view = webviewView;
        // The sidebar needs to say hello before we start throwing messages at it.
        this.ready = false;
        webviewView.onDidDispose(() => { this._view = undefined; this.ready = false; });
        webviewView.webview.options = {
            enableScripts: true,
            localResourceRoots: [this._extensionUri]
        };
        webviewView.webview.onDidReceiveMessage(async (data) => {
            if (!data || typeof data.type !== "string")
                return;
            switch (data.type) {
                case "ready": {
                    this.ready = true;
                    for (const action of this.pendingActions.splice(0))
                        await this.handleQuickAction(action);
                    break;
                }
                case "sendMessage": {
                    if (typeof data.text === "string")
                        await this.handleUserMessage(data.text);
                    break;
                }
                case "quickAction": {
                    await this.handleQuickAction(data.action);
                    break;
                }
                case "applyCode": {
                    if (typeof data.code === "string" && ["smart", "caret", "file"].includes(data.mode))
                        await this.applyCodeToEditor(data.code, data.mode);
                    break;
                }
                case "undoAction": {
                    await vscode.commands.executeCommand("undo");
                    this._view?.webview.postMessage({ type: "undoSuccess" });
                    break;
                }
                case "openUrl": {
                    if (typeof data.url === "string" && /^https?:\/\//i.test(data.url)) {
                        vscode.env.openExternal(vscode.Uri.parse(data.url));
                    }
                    break;
                }
                case "openSettings": {
                    await vscode.commands.executeCommand("workbench.action.openSettings", "auev");
                    break;
                }
                case "changeModel": {
                    if (typeof data.model === "string" && data.model.trim())
                        await vscode.workspace.getConfiguration("auev").update("model", data.model, vscode.ConfigurationTarget.Global);
                    break;
                }
                case "requestAddCustomModel": {
                    const newModel = await vscode.window.showInputBox({
                        prompt: "Enter custom model name (e.g., deepseek/deepseek-r1, qwen/qwen-2.5-coder-32b, ollama/codellama)",
                        placeHolder: "provider/model-id"
                    });
                    if (newModel && newModel.trim()) {
                        await aiClient_1.AuevAiClient.addCustomModel(newModel.trim());
                        vscode.window.showInformationMessage(`AUEV: Custom model '${newModel.trim()}' added and selected.`);
                        if (this._view) {
                            this._view?.webview.postMessage({ type: "models", models: aiClient_1.AuevAiClient.getAvailableModels(), selected: aiClient_1.AuevAiClient.getModel() });
                        }
                    }
                    break;
                }
            }
        });
        webviewView.webview.html = this._getHtmlForWebview(webviewView.webview);
    }
    async postExternalAction(action) {
        if (!this._view || !this.ready) {
            this.pendingActions.push(action);
            await vscode.commands.executeCommand("auev.chatView.focus");
            return;
        }
        await this.handleQuickAction(action);
    }
    async handleUserMessage(userPrompt) {
        if (!this._view || this.busy || !userPrompt.trim())
            return;
        this.busy = true;
        this._view?.webview.postMessage({
            type: "addMessage",
            message: { text: userPrompt, isUser: true }
        });
        this._view?.webview.postMessage({ type: "setLoading", loading: true, status: "AUEV is thinking..." });
        const editor = vscode.window.activeTextEditor;
        const document = editor?.document;
        const selection = editor?.selection;
        const selectedText = (!selection?.isEmpty && document) ? document.getText(selection) : "";
        const fileContent = document ? document.getText() : "";
        const fileName = document?.fileName.split(/[/\\]/).pop() || "";
        const languageId = document?.languageId || "";
        const contextCode = selectedText || fileContent;
        try {
            const response = await aiClient_1.AuevAiClient.chat(userPrompt, contextCode, fileName, languageId);
            this._view?.webview.postMessage({ type: "setLoading", loading: false });
            this._view?.webview.postMessage({
                type: "addMessage",
                message: { text: response, isUser: false }
            });
        }
        catch (err) {
            this._view?.webview.postMessage({ type: "setLoading", loading: false });
            this._view?.webview.postMessage({
                type: "addMessage",
                message: { text: `⚠️ Error: ${err.message || err}`, isUser: false }
            });
        }
        finally {
            this.busy = false;
        }
    }
    async handleQuickAction(action) {
        if (!this._view || this.busy)
            return;
        if (action === "apiKeyGuide") {
            this._view?.webview.postMessage({
                type: "addMessage",
                message: { text: aiClient_1.AuevAiClient.getApiKeyGuideMarkdown(), isUser: false }
            });
            return;
        }
        const editor = vscode.window.activeTextEditor;
        if (!editor) {
            this._view?.webview.postMessage({
                type: "addMessage",
                message: { text: "⚠️ No file open in editor to perform this action.", isUser: false }
            });
            return;
        }
        const document = editor.document;
        const selection = editor.selection;
        const selectedText = (!selection.isEmpty) ? document.getText(selection) : "";
        const code = selectedText || document.getText();
        const fileName = document.fileName.split(/[/\\]/).pop() || "Untitled";
        const languageId = document.languageId;
        let actionLabel = "";
        let runner;
        switch (action) {
            case "audit":
                actionLabel = "🛡️ SAST Security Audit";
                runner = () => aiClient_1.AuevAiClient.runAudit(fileName, languageId, code);
                break;
            case "threatModel":
                actionLabel = "🎯 STRIDE Threat Modeling";
                runner = () => aiClient_1.AuevAiClient.runThreatModel(fileName, languageId, code);
                break;
            case "supplyChain":
                actionLabel = "📦 Supply Chain & Dependency Audit";
                runner = () => aiClient_1.AuevAiClient.runSupplyChainAudit(fileName, languageId, code);
                break;
            case "inputShield":
                actionLabel = "🔒 Input Validation & Contract Shield";
                runner = () => aiClient_1.AuevAiClient.runInputShield(fileName, languageId, code);
                break;
            case "sanitize":
                actionLabel = "🧹 Sanitize Secrets";
                runner = () => aiClient_1.AuevAiClient.runSanitize(fileName, languageId, code);
                break;
            case "refactor":
                actionLabel = "⚡ Refactor Code";
                runner = () => aiClient_1.AuevAiClient.runRefactor(fileName, languageId, code);
                break;
            case "tests":
                actionLabel = "🧪 Generate Tests";
                runner = () => aiClient_1.AuevAiClient.runGenerateTests(fileName, languageId, code);
                break;
            case "explain":
                actionLabel = "💡 Explain Code";
                runner = () => aiClient_1.AuevAiClient.runExplain(fileName, languageId, code);
                break;
            default:
                return;
        }
        this.busy = true;
        this._view?.webview.postMessage({
            type: "addMessage",
            message: { text: `Running ${actionLabel} on ${fileName}...`, isUser: true }
        });
        this._view?.webview.postMessage({ type: "setLoading", loading: true, status: `Executing ${actionLabel}...` });
        try {
            const response = await runner();
            this._view?.webview.postMessage({ type: "setLoading", loading: false });
            this._view?.webview.postMessage({
                type: "addMessage",
                message: { text: response, isUser: false }
            });
        }
        catch (err) {
            this._view?.webview.postMessage({ type: "setLoading", loading: false });
            this._view?.webview.postMessage({
                type: "addMessage",
                message: { text: `⚠️ Error during ${actionLabel}: ${err.message || err}`, isUser: false }
            });
        }
        finally {
            this.busy = false;
        }
    }
    async applyCodeToEditor(rawCode, mode) {
        const editor = vscode.window.activeTextEditor;
        if (!editor) {
            vscode.window.showWarningMessage("AUEV: No active editor to apply code into.");
            return;
        }
        const cleanCode = this.extractCode(rawCode);
        // VS Code can reject an edit. No victory dance until it actually lands.
        const applied = await editor.edit(editBuilder => {
            if (mode === "caret") {
                editBuilder.insert(editor.selection.active, cleanCode);
            }
            else if (mode === "file") {
                editBuilder.replace(new vscode.Range(editor.document.positionAt(0), editor.document.positionAt(editor.document.getText().length)), cleanCode);
            }
            else {
                editBuilder.replace(editor.selection, cleanCode);
            }
        });
        if (applied)
            vscode.window.showInformationMessage("AUEV: Applied generated code.");
        else
            vscode.window.showWarningMessage("AUEV: The edit could not be applied. The document may have changed or be read-only.");
    }
    extractCode(text) {
        const match = /```(?:[a-zA-Z0-9_-]*)?\r?\n([\s\S]*?)```/.exec(text);
        if (match) {
            return match[1];
        }
        return text;
    }
    _getHtmlForWebview(webview) {
        const config = vscode.workspace.getConfiguration("auev");
        const currentModel = config.get("model", "gpt-4o");
        const isParanoid = config.get("paranoidMode", true);
        const hasKeyOrCustom = aiClient_1.AuevAiClient.getApiKey().length > 0 || aiClient_1.AuevAiClient.getCustomApiUrl().length > 0;
        const availableModels = aiClient_1.AuevAiClient.getAvailableModels();
        const escapeHtml = (value) => value.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
        const nonce = (0, crypto_1.randomBytes)(16).toString("hex");
        const modelOptionsHtml = availableModels.map(m => `<option value="${escapeHtml(m)}" ${currentModel === m ? "selected" : ""}>${escapeHtml(m)}</option>`).join("\n");
        return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
    :root {
      --bg: #1e1e1e;
      --card-bg: #252526;
      --bubble-user: #2b313a;
      --accent: #2f80ed;
      --text: #cccccc;
      --text-bright: #ffffff;
      --border: #333333;
      --pill-bg: #2a2d34;
      --pill-border: #3c404b;
      --green: #81c784;
      --code-string: #ce9178;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      font-size: 13px;
      display: flex;
      flex-direction: column;
      height: 100vh;
      overflow: hidden;
    }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 10px 12px;
      background: var(--card-bg);
      border-bottom: 1px solid var(--border);
    }
    .logo-container {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .logo-text {
      font-weight: bold;
      color: var(--accent);
      font-size: 14px;
    }
    .badge {
      font-size: 10px;
      font-weight: 600;
      padding: 2px 7px;
      border-radius: 10px;
      background: #1b382b;
      color: var(--green);
      border: 1px solid #2e7d32;
    }
    .header-icons {
      display: flex;
      gap: 8px;
    }
    .icon-btn {
      background: transparent;
      border: none;
      color: #888;
      cursor: pointer;
      font-size: 14px;
      padding: 2px 5px;
      border-radius: 4px;
    }
    .icon-btn:hover { color: #fff; background: rgba(255,255,255,0.1); }
    .security-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 5px 12px;
      background: #161b22;
      border-bottom: 1px solid var(--border);
      font-size: 10px;
      font-weight: 600;
      color: #81c784;
    }
    .version-tag {
      color: #58a6ff;
      font-weight: bold;
    }
    .quick-actions {
      display: flex;
      gap: 6px;
      padding: 8px 10px;
      overflow-x: auto;
      background: var(--bg);
      border-bottom: 1px solid var(--border);
      scrollbar-width: none;
    }
    .quick-actions::-webkit-scrollbar { display: none; }
    .action-pill {
      background: var(--pill-bg);
      border: 1px solid var(--pill-border);
      color: #e1e1e1;
      font-size: 11px;
      font-weight: 600;
      padding: 4px 9px;
      border-radius: 12px;
      cursor: pointer;
      white-space: nowrap;
      transition: background 0.15s ease;
    }
    .action-pill:hover { background: #373b45; border-color: var(--accent); }
    .chat-history {
      flex: 1;
      overflow-y: auto;
      padding: 12px 10px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .message {
      display: flex;
      flex-direction: column;
      max-width: 95%;
    }
    .message.user { align-self: flex-end; }
    .message.bot { align-self: flex-start; }
    .author-tag {
      font-size: 11px;
      font-weight: bold;
      color: #888;
      margin-bottom: 4px;
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .bubble {
      padding: 9px 12px;
      border-radius: 8px;
      line-height: 1.5;
      word-break: break-word;
      white-space: pre-wrap;
    }
    .message.user .bubble {
      background: var(--bubble-user);
      color: #e1e1e1;
    }
    .message.bot .bubble {
      background: transparent;
      color: var(--text);
      padding: 0;
    }
    .code-card {
      background: #181818;
      border: 1px solid var(--border);
      border-radius: 6px;
      margin-top: 8px;
      overflow: hidden;
    }
    .code-card-header {
      background: #252526;
      padding: 4px 10px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 11px;
      color: #aaa;
      font-weight: 600;
    }
    .code-content {
      padding: 10px 12px;
      font-family: 'Consolas', 'Courier New', monospace;
      font-size: 12px;
      color: var(--code-string);
      overflow-x: auto;
      white-space: pre;
    }
    .code-footer {
      display: flex;
      gap: 6px;
      padding: 6px 8px;
      background: #202020;
      border-top: 1px solid var(--border);
    }
    .card-btn {
      font-size: 11px;
      font-weight: 600;
      padding: 4px 8px;
      border-radius: 4px;
      cursor: pointer;
      border: none;
    }
    .btn-apply { background: var(--accent); color: #fff; flex: 1; }
    .btn-apply:hover { background: #236bc7; }
    .btn-caret { background: transparent; border: 1px solid #555; color: #ddd; }
    .btn-caret:hover { background: #333; }
    .btn-copy { background: transparent; color: #fff; cursor: pointer; border: none; font-size: 11px; }
    .btn-copy:hover { text-decoration: underline; }
    .input-container {
      padding: 10px;
      background: var(--bg);
      border-top: 1px solid var(--border);
    }
    .input-card {
      background: var(--card-bg);
      border: 1px solid #3e3e42;
      border-radius: 8px;
      padding: 8px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    textarea {
      background: transparent;
      border: none;
      color: #e1e1e1;
      font-family: inherit;
      font-size: 13px;
      resize: none;
      outline: none;
      min-height: 38px;
      max-height: 180px;
      line-height: 1.4;
    }
    .input-toolbar {
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    select {
      background: #333;
      color: #fff;
      border: none;
      padding: 3px 8px;
      border-radius: 10px;
      font-size: 11px;
      outline: none;
      cursor: pointer;
      max-width: 170px;
    }
    .send-btn {
      background: var(--accent);
      color: #fff;
      font-size: 12px;
      font-weight: bold;
      border: none;
      padding: 4px 12px;
      border-radius: 4px;
      cursor: pointer;
    }
    .send-btn:hover { background: #236bc7; }
    .spinner {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      color: #aaa;
      padding-top: 4px;
    }
    .dot { width: 6px; height: 6px; background: var(--accent); border-radius: 50%; animation: pulse 1s infinite alternate; }
    @keyframes pulse { from { opacity: 0.3; transform: scale(0.8); } to { opacity: 1; transform: scale(1.2); } }
  </style>
</head>
<body>
  <div class="header">
    <div class="logo-container">
      <span class="logo-text">AUEV</span>
      <span class="badge">${isParanoid ? "🛡️ Paranoid" : "⚡ Standard"}</span>
    </div>
    <div class="header-icons">
      <button class="icon-btn" id="guideBtn" title="How to get API Keys (Free & Paid)">🔑 Keys</button>
      <button class="icon-btn" id="clearBtn" title="Clear Chat">🗑️</button>
      <button class="icon-btn" id="settingsBtn" title="AUEV Settings">⚙</button>
    </div>
  </div>

  <div class="security-bar">
    <span>🛡️ ${isParanoid ? "OWASP Top 10 • STRIDE • Heuristic Shields" : "Standard Dev Shield"}</span>
    <span class="version-tag">v0.7a</span>
  </div>

  <div class="quick-actions">
    <button class="action-pill" data-action="apiKeyGuide" title="API Key Setup Guide">🔑 Keys Guide</button>
    <button class="action-pill" data-action="audit" title="OWASP SAST Security Audit & Scorecard">🛡️ SAST Audit</button>
    <button class="action-pill" data-action="threatModel" title="STRIDE Threat Modeling">🎯 STRIDE Threat</button>
    <button class="action-pill" data-action="supplyChain" title="Dependency & CVE Audit">📦 Supply Chain</button>
    <button class="action-pill" data-action="inputShield" title="Input Validation & Schema Contracts">🔒 Input Shield</button>
    <button class="action-pill" data-action="sanitize" title="Sanitize Secrets & Crypto">🧹 Sanitize</button>
    <button class="action-pill" data-action="refactor" title="Clean Code & Performance">⚡ Refactor</button>
    <button class="action-pill" data-action="tests" title="Generate Unit Tests">🧪 Tests</button>
    <button class="action-pill" data-action="explain" title="Architectural Breakdown">💡 Explain</button>
  </div>

  <div class="chat-history" id="chatHistory">
    <div class="message bot">
      <div class="author-tag">AUEV</div>
      <div class="bubble">${hasKeyOrCustom
            ? "Hello! I am AUEV (AI Unified Editor Vision) v0.7a. Security-first pair programming suite activated. Ready to build robust, secure software."
            : "👋 Welcome to <b>AUEV v0.7a</b>! Security-first AI pair programming suite.<br><br>💡 To start coding, you can connect an API key or run <b>100% Free Local AI</b> (Ollama) with zero keys required!<br><br>Click the <b>🔑 Keys</b> button above or the <b>🔑 Keys Guide</b> pill below to get set up in 30 seconds."}</div>
    </div>
  </div>

  <div class="input-container">
    <div class="input-card">
      <textarea id="promptInput" placeholder="Ask AUEV or click security tools (Enter to send)..." rows="2"></textarea>
      <div class="input-toolbar">
        <select id="modelSelector">
          <optgroup label="Available Models">
            ${modelOptionsHtml}
          </optgroup>
          <option value="__add_custom__">➕ Add Custom Model...</option>
        </select>
        <button class="send-btn" id="sendBtn">Send ⏎</button>
      </div>
    </div>
  </div>

  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const chatHistory = document.getElementById('chatHistory');
    const promptInput = document.getElementById('promptInput');
    const sendBtn = document.getElementById('sendBtn');
    const clearBtn = document.getElementById('clearBtn');
    const settingsBtn = document.getElementById('settingsBtn');
    const modelSelector = document.getElementById('modelSelector');

    function scrollToBottom() {
      chatHistory.scrollTop = chatHistory.scrollHeight;
    }

    function appendMessage(text, isUser) {
      const msgDiv = document.createElement('div');
      msgDiv.className = 'message ' + (isUser ? 'user' : 'bot');

      if (!isUser) {
        const tag = document.createElement('div');
        tag.className = 'author-tag';
        tag.textContent = 'AUEV';
        msgDiv.appendChild(tag);
      }

      function formatMarkdown(str) {
        const escaped = str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
        return escaped
          .replace(/\\[([^\\]]+)\\]\\((https?:\\/\\/[^\\s)]+)\\)/g, '<a href="$2" style="color:var(--accent)">$1 ↗</a>')
          .replace(/\\*\\*([^*]+)\\*\\*/g, '<b>$1</b>')
          .replace(new RegExp('\\x60([^\\x60]+)\\x60', 'g'), '<code>$1</code>');
      }

      const hasCode = !isUser && text.includes('\`\`\`');
      if (hasCode) {
        const parts = text.split(/(\`\`\`[\\s\\S]*?\`\`\`)/g);
        parts.forEach(part => {
          if (part.startsWith('\`\`\`') && part.endsWith('\`\`\`')) {
            const langMatch = part.match(/^\`\`\`([a-zA-Z0-9_-]+)/);
            const lang = langMatch ? langMatch[1] : 'CODE';
            const code = part.replace(/^\`\`\`[a-zA-Z0-9_-]*\\r?\\n?/, '').replace(/\\r?\\n?\`\`\`$/, '');

            const card = document.createElement('div');
            card.className = 'code-card';

            const cardHeader = document.createElement('div');
            cardHeader.className = 'code-card-header';
            cardHeader.innerHTML = '<span>' + lang.toUpperCase() + '</span><button class="btn-copy">📋 Copy</button>';
            card.appendChild(cardHeader);

            const copyBtn = cardHeader.querySelector('.btn-copy');
            copyBtn.onclick = () => {
              navigator.clipboard.writeText(code);
              copyBtn.textContent = '✓ Copied';
              setTimeout(() => { copyBtn.textContent = '📋 Copy'; }, 2000);
            };

            const content = document.createElement('div');
            content.className = 'code-content';
            content.textContent = code;
            card.appendChild(content);

            const footer = document.createElement('div');
            footer.className = 'code-footer';

            const applyBtn = document.createElement('button');
            applyBtn.className = 'card-btn btn-apply';
            applyBtn.textContent = '⚡ Apply / Replace';
            applyBtn.onclick = () => {
              vscode.postMessage({ type: 'applyCode', code: part, mode: 'smart' });
            };

            const caretBtn = document.createElement('button');
            caretBtn.className = 'card-btn btn-caret';
            caretBtn.textContent = '➕ Caret';
            caretBtn.onclick = () => {
              vscode.postMessage({ type: 'applyCode', code: part, mode: 'caret' });
            };

            footer.appendChild(applyBtn);
            footer.appendChild(caretBtn);
            card.appendChild(footer);
            msgDiv.appendChild(card);
          } else if (part.trim().length > 0) {
            const bubble = document.createElement('div');
            bubble.className = 'bubble';
            bubble.innerHTML = formatMarkdown(part.trim());
            msgDiv.appendChild(bubble);
          }
        });
      } else {
        const bubble = document.createElement('div');
        bubble.className = 'bubble';
        bubble.innerHTML = formatMarkdown(text);
        msgDiv.appendChild(bubble);
      }

      chatHistory.appendChild(msgDiv);
      scrollToBottom();
    }

    function send() {
      const text = promptInput.value.trim();
      if (!text || sendBtn.disabled) return;
      promptInput.value = '';
      vscode.postMessage({ type: 'sendMessage', text });
    }

    sendBtn.onclick = send;
    promptInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        send();
      }
    });

    const guideBtn = document.getElementById('guideBtn');
    if (guideBtn) {
      guideBtn.onclick = () => {
        vscode.postMessage({ type: 'quickAction', action: 'apiKeyGuide' });
      };
    }

    clearBtn.onclick = () => {
      if (sendBtn.disabled) return;
      chatHistory.innerHTML = '';
      appendMessage('Chat cleared. Ready for your next mission.', false);
    };

    settingsBtn.onclick = () => {
      vscode.postMessage({ type: 'openSettings' });
    };

    document.addEventListener('click', (e) => {
      const a = e.target.closest('a');
      if (a && a.href && a.href.startsWith('http')) {
        e.preventDefault();
        vscode.postMessage({ type: 'openUrl', url: a.href });
      }
    });

    modelSelector.onchange = () => {
      if (modelSelector.value === '__add_custom__') {
        vscode.postMessage({ type: 'requestAddCustomModel' });
      } else {
        vscode.postMessage({ type: 'changeModel', model: modelSelector.value });
      }
    };

    document.querySelectorAll('.action-pill').forEach(pill => {
      pill.onclick = () => {
        const action = pill.getAttribute('data-action');
        vscode.postMessage({ type: 'quickAction', action });
      };
    });

    let spinnerElem = null;

    window.addEventListener('message', event => {
      const msg = event.data;
      if (msg.type === 'addMessage') {
        appendMessage(msg.message.text, msg.message.isUser);
      } else if (msg.type === 'models') {
        modelSelector.querySelector('optgroup').replaceChildren(...msg.models.map(model => {
          const option = document.createElement('option'); option.value = model; option.textContent = model; return option;
        }));
        modelSelector.value = msg.selected;
      } else if (msg.type === 'setLoading') {
        sendBtn.disabled = !!msg.loading;
        document.querySelectorAll('.action-pill').forEach(pill => { pill.disabled = !!msg.loading; });
        if (msg.loading) {
          if (!spinnerElem) {
            spinnerElem = document.createElement('div');
            spinnerElem.className = 'spinner';
            spinnerElem.innerHTML = '<div class="dot"></div><span>' + (msg.status || 'Thinking...') + '</span>';
            chatHistory.appendChild(spinnerElem);
            scrollToBottom();
          }
        } else {
          if (spinnerElem) {
            spinnerElem.remove();
            spinnerElem = null;
          }
        }
      }
    });
    vscode.postMessage({ type: 'ready' });
  </script>
</body>
</html>`;
    }
}
exports.AuevChatViewProvider = AuevChatViewProvider;
//# sourceMappingURL=chatViewProvider.js.map