The ghosts got some manners. 👻

This patch fixes the VS Code sidebar failing to load, commands disappearing on first open, and completion requests getting stuck or arriving after the code changed. Code insertion now keeps its indentation and literal escapes, and failed edits no longer get a victory message.

Chat rendering escapes untrusted HTML, API calls have deadlines, custom Anthropic endpoints use the right protocol, and adding a model no longer wipes the chat. IntelliJ also gets fixes for keyless local completions, stale results and listener cleanup.

**Versions:** GitHub release/tag `0.7a`; VS Code package `0.7.1`.

**Checked:** clean dependency installation (zero reported vulnerabilities), TypeScript compilation, all ten regression tests, VSIX packaging, and the Gradle build with Kotlin compilation and plugin instrumentation. The Gradle project has no test sources (`test NO-SOURCE`).

The packaged VSIX is attached to this release. Interactive testing inside VS Code and IntelliJ was not available in this environment.
