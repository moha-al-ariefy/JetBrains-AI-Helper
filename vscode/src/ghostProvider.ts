import * as vscode from "vscode";
import { AuevAiClient } from "./aiClient";
import { GhostSanitizer } from "./ghostSanitizer";

export class AuevInlineCompletionProvider implements vscode.InlineCompletionItemProvider, vscode.Disposable {
  private active?: AbortController;

  public dispose(): void { this.active?.abort(); }

  public async provideInlineCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position,
    context: vscode.InlineCompletionContext,
    token: vscode.CancellationToken
  ): Promise<vscode.InlineCompletionItem[] | undefined> {
    this.active?.abort();
    if (!AuevAiClient.isGhostEnabled() || token.isCancellationRequested) return;
    const controller = new AbortController();
    this.active = controller;
    const cancellation = token.onCancellationRequested(() => controller.abort());
    const version = document.version;
    try {
      // Give each request its own timer. Cancelled ghosts still need an exit door.
      await new Promise<void>(resolve => {
        const finish = () => {
          clearTimeout(timer);
          controller.signal.removeEventListener("abort", finish);
          resolve();
        };
        const timer = setTimeout(finish, 350);
        controller.signal.addEventListener("abort", finish, { once: true });
        if (controller.signal.aborted) finish();
      });
      if (controller.signal.aborted || document.version !== version) return;
      const offset = document.offsetAt(position);
      const text = document.getText();
      const prefix = text.slice(Math.max(0, offset - 2500), offset);
      const suffix = text.slice(offset, offset + 1000);
      if (!prefix.trim()) return;
      const raw = await AuevAiClient.completeGhost(prefix, suffix, controller.signal);
      if (controller.signal.aborted || document.version !== version || !AuevAiClient.isGhostEnabled() || !raw.trim()) return;
      if (GhostSanitizer.containsSecrets(raw)) return;
      const linePrefix = document.lineAt(position.line).text.slice(0, position.character);
      const result = GhostSanitizer.sanitize(linePrefix, suffix, raw);
      if (!result.textToInsert.trim()) return;
      const range = new vscode.Range(position.translate(0, -Math.min(result.charsToDelete, position.character)), position);
      return [new vscode.InlineCompletionItem(result.textToInsert, range)];
    } catch {
      return;
    } finally {
      cancellation.dispose();
      if (this.active === controller) this.active = undefined;
    }
  }
}
