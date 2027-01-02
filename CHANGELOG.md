# Changelog

## Unreleased

- **Accessibility checks** — `assertA11y()` / `checkA11y()` scan a page with axe-core against WCAG 2.0–2.2 A/AA (`WCAG_AA_TAGS`). Options: `tags`, `include`, `exclude`, `disableRules`, `minImpact`, `legacyMode`, and `attachTo` to attach the report to the test. Failures throw `A11yAssertionError` with the text from `formatA11yReport()`. Requires the optional peer `@axe-core/playwright` (see `docs/A11Y.md`)
- Selftest: `/a11y/pass` and `/a11y/fail` fixture pages

## 0.6.1 — 2027-01-02

- **Fixed:** `MailpitClient` search now uses `/api/v1/search`, so `search` is honored and `waitForEmail({ to })` finds messages older than the newest 50.
- **Fixed:** `ApiClient` `redactValues` are now hidden in logged headers and bodies and in error messages, as well as in logged URLs.

## 0.6.0 — 2026-12-15

- **Breaking:** depend on Zod 4 (`zod` ^4.6.6). `assertSchema` and `ApiClient` `schema` now take Zod 4 schemas. Call sites that build schemas with `z.object` / `z.string` / `safeParse` stay the same, but the schema must come from Zod 4. Zod 3 schema objects are not assignable to Zod 4's `ZodType` (the `Def` generic is gone; generics are `(output, input)`). Upgrade the consumer's `zod` dependency to v4 in the same change, or stop passing schemas into playkit until that upgrade. Apps that never pass a schema are unaffected.

## 0.5.0 — 2026-08-09

- **Outline-session hardening** (aria twins, uploads, cookie→API):
  - `byAriaLabel` / `clickByAriaLabel`: `preferVisible` option — skip hidden Radix/menu twins; **`clickByAriaLabel` defaults `preferVisible: true`**, falling back to the first match if none are visible
  - `setFilesViaChooser(page, trigger, files)` — wait for `filechooser` then `setFiles` (slash-menu Image / Upload flows)
  - `cookiesToBearer(storageState | path, cookieName)` — `Bearer <token>` from Playwright storage-state cookies (e.g. Outline `accessToken`)
- **Resilient UI automation helpers** — for driving third-party/adversarial SPAs (no stable test ids, occasional bot walls) rather than your own instrumented app:
  - `byAriaLabel()` / `clickByAriaLabel()` — find/click by a regex over `aria-label`, scoped to a `Page` or a narrower `Locator` (e.g. one dialog)
  - `withDialog()` — retry an action against a modal that might have silently closed, reopening it first via a caller-supplied `reopen()`
  - `fillContentEditable()` — type into `contenteditable` rich-text fields (not just `<textarea>`), splitting on blank lines so multi-paragraph/bulleted text renders as separate blocks instead of collapsing
  - `runPersistentSession()` — keep one browser session open across many runs via `RUN`/`READY`/`CLOSE` flag files instead of relaunching (and re-authenticating) every time; auto-relaunches on an unexpected crash
  - `NetworkErrorMonitor`: `useDefaultExcludes` + exported `COMMON_NOISE_PATTERNS` (ad/telemetry pixel hosts) so consumers stop hand-rolling the same exclude list per project
- Ops: npm publish is hard-required in the tag release job (removed soft-fail); `NPM_PUBLISH_TOKEN` + Outline update scopes documented as done in `docs/OPS.md` / `ROADMAP.md`

## 0.4.0 — 2026-07-15

- **CLI** — `playkit init` scaffolds `e2e/` + CI snippet; `playkit smoke` post-deploy public-host + health ping
- **Retry presets** — `PLAYKIT_RETRY_PRESET=strictCi|flakyNetwork|default` wired through `loadConfig` (`RETRY_PRESETS` export)
- **Gitea npm registry** — `publishConfig` + release-job `npm publish`; consumer docs in `docs/NPM_REGISTRY.md`
- Docs: CONSUMER/ROADMAP updated for v0.4; selftest + Outline sync remain as of 0.3.x line

## 0.3.1 — 2026-07-14

- **Network interception / error monitor** — `interceptNetworkCall()`, `startNetworkErrorMonitor()` (see `docs/NETWORK.md`)
- Tests: expand coverage for network helpers — `NetworkErrorMonitor` (record/dedupe/exclude/minStatus/assert), `interceptNetworkCall` (spy/fulfill/handler/method continue/non-JSON), plus `globToRegExp` / `responseMatchesFilter`
- Docs: `docs/OUTLINE.md` checklist (update Outline QA & Dev Playkit page on each release); `docs/IDEAS.md` for OSS-borrowed backlog; adoption pause (no new consumer repos until soak)
- CI: add tag-triggered `release` job (`.gitea/workflows/ci.yml`) — re-runs build/test, verifies tag matches `package.json` version and `CHANGELOG.md` documents it, creates a Gitea release with an `npm pack` tarball attached. Requires a one-time `RELEASE_TOKEN` Actions secret.
- Docs: bump install pin examples from `v0.1.0` to `v0.3.0` (README, CONSUMER.md)
- Docs: lead with Mailpit (homelab default) instead of Mailtrap in README email section; use `createMailInbox()` + `readMailHtml()` in the example instead of a provider-specific client
- Ops: Pushgateway + `live-playkit` Grafana board now provisioned via ansible `deploy/observability/`
- **Self-test suite** — `selftest/` fake site + Playwright CI job (`docs/SELFTEST.md`)
- **Outline sync** — `scripts/outline-sync-playkit.py`

## 0.3.0 — 2026-07-14

- **Zod schema asserts** — `assertSchema()` + optional `schema` on `ApiClient` requests
- **storageState helpers** — `saveStorageState()`, `storageStateUse()`
- **Trace-on-failure preset** — `playkitFailureArtifacts()` for Playwright `use`
- Mailpit adapter marked shipped (was in 0.2.1)

## 0.2.1 — 2026-07-14

- **Mailpit** client + `createMailInbox()` (prefer homelab Mailpit, else Mailtrap SaaS)

## 0.2.0 — 2026-07-14

- **Mailtrap** Email Testing client: `MailtrapClient`, `waitForEmail`, `extractLinks` / `firstLinkMatching`
- Export path `@levkin/playkit/mail`

## 0.1.1 — 2026-07-14

- Add `prepare` script so git installs build `dist/` for consumers

## 0.1.0 — 2026-07-14

Initial release.

- Browser: `BasePage`, `click`, `fill`, `safeGoto`, visibility waits, `waitForUrlHost`, `assertPublicHost`
- API: `ApiClient` with status expectations and secret redaction
- Metrics: `TimingCollector` + Pushgateway helper
- Config/logging helpers + consumer docs
