# Playwright Inbuilt 3-Agent Workflow (Planner, Generator, Healer)

Playwright ships a built-in test MCP server (`npx playwright run-test-mcp-server`) and three coupled agent roles via `npx playwright init-agents`. Use this reference when pairing AI agents with `playkit` or scoping Offer A (Playwright CI) client pilots.

## Quick Setup

Scaffold the official agent definitions and MCP config in any Playwright repo:

```bash
npx playwright init-agents --loop=vscode
```

This creates:
- `specs/README.md` — directory for markdown test plans
- `seed.spec.ts` — baseline environment/auth seed spec
- `.github/agents/playwright-test-{planner,generator,healer}.agent.md`
- `.vscode/mcp.json` wired to `npx playwright run-test-mcp-server`

```json
{
  "mcpServers": {
    "playwright-test": {
      "type": "stdio",
      "command": "npx",
      "args": ["playwright", "run-test-mcp-server"],
      "tools": ["*"]
    }
  }
}
```

## The Coupled Three-Agent Loop

### 1. Planner (`playwright-test-planner`)
- Calls `planner_setup_page` once, then explores via **accessibility snapshots (`browser_snapshot`)** instead of burning tokens on screenshots unless visually necessary.
- Maps happy paths, boundary/edge cases, and negative validation paths assuming a fresh/blank starting state.
- Saves an independent, human-reviewable markdown spec via `planner_save_plan` under `specs/`.

### 2. Generator (`playwright-test-generator`)
- Reads the approved `specs/*.md` plan and initializes via `generator_setup_page`.
- Executes every planned step and assertion **live in the real browser** first, then reads the deterministic action trace (`generator_read_log`).
- Writes **one scenario per `.spec.ts` file** (`generator_write_test`) with verbatim step comments and locator best practices derived from the live run.

### 3. Healer (`playwright-test-healer`)
- Runs the suite (`test_run`), attaches to each failure (`test_debug`), and inspects live DOM snapshots, console messages, network requests, and resilient locator suggestions (`browser_generate_locator`).
- Fixes **one failure at a time** and re-runs to verify.
- **Hard guardrails to keep in `playkit` & Offer A:**
  - Never wait on `networkidle` or use deprecated/flaky timing hacks.
  - When a test fails because of a real application bug (not a stale selector), mark it `test.fixme()` with a comment explaining expected vs actual behavior rather than weakening the assertion.

## How This Pairs with `playkit`

- Keep `playkit`'s deterministic helpers (`network` error monitor, `trace: 'on-first-retry'`, strict assertions, CI gates) as the **verification layer** outside the agent's write loop.
- Use **Planner** to produce client-readable markdown coverage plans before writing code.
- Use **Generator** against live staging URLs (or local dev servers) to draft initial specs rapidly without guessing selectors.
- Use **Healer** during PR triage to diagnose selector drift while enforcing honest CI (never silencing genuine regressions).
