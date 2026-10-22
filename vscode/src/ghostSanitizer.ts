/**
 * AUEV - Dual-Agent Ghost Sanitizer & Local Heuristic Shield
 * Ported and enhanced from AUEV Kotlin engine.
 */

export interface MergeResult {
  textToInsert: string;
  charsToDelete: number;
}

export class GhostSanitizer {
  private static readonly SECRET_PATTERNS = [
    /AKIA[0-9A-Z]{16}/,                                         // AWS Access Key
    /sk-[a-zA-Z0-9]{48,}/,                                       // OpenAI API Key
    /sk-proj-[a-zA-Z0-9\-_]{48,}/,                               // OpenAI Project Key
    /sk-ant-[a-zA-Z0-9\-_]{32,}/,                                // Anthropic Key
    /gsk_[a-zA-Z0-9]{48,}/,                                      // Groq Key
    /ghp_[a-zA-Z0-9]{36}/,                                       // GitHub Classic PAT
    /github_pat_[a-zA-Z0-9_]{82}/,                               // GitHub Fine-grained PAT
    /-----BEGIN [A-Z ]+PRIVATE KEY-----/,                        // RSA / EC / SSH private key
    /ey[A-Za-z0-9-_]{10,}\.ey[A-Za-z0-9-_]{10,}\.[A-Za-z0-9-_]{10,}/, // JWT Token
    /(postgres|mysql|mongodb|redis):\/\/[^:]+:[^@]+@/i,          // DB Connection URI
    /(password|secret|token|api[_-]?key)["']?\s*[:=]\s*["'][a-zA-Z0-9_\-@!#$%^&*]{8,}["']/i
  ];

  /**
   * Check whether raw completion hallucinates or leaks credentials
   */
  public static containsSecrets(text: string): boolean {
    return this.SECRET_PATTERNS.some((pattern) => pattern.test(text));
  }

  /**
   * Clean markdown, resolve prefix/suffix overlap, and sanitize security hazards
   */
  public static sanitize(userPrefix: string, userSuffix: string, aiSuggestion: string): MergeResult {
    // Leave escapes and spaces alone. Python has enough reasons to be upset.
    let cleanAI = aiSuggestion.replace(/^```[^\r\n]*\r?\n/, "").replace(/\r?\n```\s*$/, "");
    const charsToDelete = 0;
    // Only trim exact repeats. A different first letter is not permission to eat your code.
    if (userPrefix && cleanAI.startsWith(userPrefix)) cleanAI = cleanAI.slice(userPrefix.length);

    // Skip the suffix we already have. One closing brace is plenty.
    if (userSuffix.trim().length > 0 && cleanAI.trim().length > 0) {
      const normalizedSuffix = userSuffix.trimStart();

      for (let i = 0; i < cleanAI.length; i++) {
        const aiChunk = cleanAI.substring(i);
        if (normalizedSuffix.startsWith(aiChunk.trimStart())) {
          const isStructural = aiChunk.trim() === "}" || aiChunk.trim() === ");" || aiChunk.trim() === ";";
          if (aiChunk.length > 3 || isStructural) {
            cleanAI = cleanAI.substring(0, i);
            break;
          }
        }
      }
    }

    // If a secret sneaks in, bin the suggestion. Quoted redactions are not a syntax fix.
    if (this.containsSecrets(cleanAI)) return { textToInsert: "", charsToDelete: 0 };

    return {
      textToInsert: cleanAI,
      charsToDelete
    };
  }
}
