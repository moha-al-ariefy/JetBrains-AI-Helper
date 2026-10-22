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
exports.AuevInlineCompletionProvider = void 0;
const vscode = __importStar(require("vscode"));
const aiClient_1 = require("./aiClient");
const ghostSanitizer_1 = require("./ghostSanitizer");
class AuevInlineCompletionProvider {
    active;
    dispose() { this.active?.abort(); }
    async provideInlineCompletionItems(document, position, context, token) {
        this.active?.abort();
        if (!aiClient_1.AuevAiClient.isGhostEnabled() || token.isCancellationRequested)
            return;
        const controller = new AbortController();
        this.active = controller;
        const cancellation = token.onCancellationRequested(() => controller.abort());
        const version = document.version;
        try {
            // Give each request its own timer. Cancelled ghosts still need an exit door.
            await new Promise(resolve => {
                const finish = () => {
                    clearTimeout(timer);
                    controller.signal.removeEventListener("abort", finish);
                    resolve();
                };
                const timer = setTimeout(finish, 350);
                controller.signal.addEventListener("abort", finish, { once: true });
                if (controller.signal.aborted)
                    finish();
            });
            if (controller.signal.aborted || document.version !== version)
                return;
            const offset = document.offsetAt(position);
            const text = document.getText();
            const prefix = text.slice(Math.max(0, offset - 2500), offset);
            const suffix = text.slice(offset, offset + 1000);
            if (!prefix.trim())
                return;
            const raw = await aiClient_1.AuevAiClient.completeGhost(prefix, suffix, controller.signal);
            if (controller.signal.aborted || document.version !== version || !aiClient_1.AuevAiClient.isGhostEnabled() || !raw.trim())
                return;
            if (ghostSanitizer_1.GhostSanitizer.containsSecrets(raw))
                return;
            const linePrefix = document.lineAt(position.line).text.slice(0, position.character);
            const result = ghostSanitizer_1.GhostSanitizer.sanitize(linePrefix, suffix, raw);
            if (!result.textToInsert.trim())
                return;
            const range = new vscode.Range(position.translate(0, -Math.min(result.charsToDelete, position.character)), position);
            return [new vscode.InlineCompletionItem(result.textToInsert, range)];
        }
        catch {
            return;
        }
        finally {
            cancellation.dispose();
            if (this.active === controller)
                this.active = undefined;
        }
    }
}
exports.AuevInlineCompletionProvider = AuevInlineCompletionProvider;
//# sourceMappingURL=ghostProvider.js.map