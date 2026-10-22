# Bug fixes and verification

Source: moha-al-ariefy/AUEV-AI-CODING-TOOL, upstream tree 6388cd03dc5bf28af5e6b03de0ac9e6dbb0dbc52.

## VS Code

- Fixed malformed regular expressions in the generated sidebar script that prevented it from parsing.
- Escape model names, user input and model responses before HTML rendering; add a nonce-based content security policy and restrict external links to HTTP(S).
- Queue commands until the sidebar reports readiness, with message listeners installed before the HTML loads.
- Settle superseded inline-completion timers, forward cancellation to requests, discard stale document results, and dispose the provider.
- Preserve source escapes and indentation. Remove speculative prefix deletion and automatic cryptographic substitutions that could corrupt otherwise valid code; secret-bearing suggestions are suppressed.
- Preserve indentation and trailing newlines when applying code; report failed editor edits accurately.
- Bound request duration, including response-body reads; route custom /messages endpoints through Anthropic's protocol.
- Keep the selected custom model in the selector and update the selector without clearing chat when adding a model.
- Prevent overlapping chat operations and accidental sends during IME composition.
- Correct the Ollama instructions to require selecting the installed model.
- Synchronize lockfile version metadata and make packaging invoke the VSCE tool through npm exec.
- Rebuild checked-in dist files and add ten regression tests.

## IntelliJ

- Allow keyless custom endpoints for ghost completions and normalize base URLs.
- Route custom /messages endpoints with Anthropic headers and request structure.
- Reject ghost results after document/caret changes or disabling the feature.
- Tie document listeners to the plugin's listener disposable.
- Preserve literal source escapes and applied-code indentation; stop logging generated completion text.

## Validation

- `npm ci` completed with zero reported vulnerabilities.
- TypeScript compilation passed.
- All ten Node regression tests passed, covering webview parsing, cancellation, stale results, safe rendering, failed editor edits, request deadlines and provider routing.
- VSIX packaging passed with `@vscode/vsce` 3.9.2.
- `bash gradlew test` passed, including Kotlin compilation and IntelliJ plugin instrumentation. The repository currently has no test sources, so Gradle reports `test NO-SOURCE`.
- `git diff --check` passed.

## Remaining check

The package and Gradle builds pass, but I could not launch VS Code or IntelliJ in this environment to exercise the extensions interactively. The generated VSIX is available at `vscode/auev-0.7.1.vsix`.
