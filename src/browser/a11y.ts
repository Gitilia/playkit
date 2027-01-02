import type { Page, TestInfo } from '@playwright/test';
import { createLogger, type Logger } from '../logging/logger.js';

/** axe-core tags for WCAG 2.0, 2.1 and 2.2 at levels A and AA. */
export const WCAG_AA_TAGS: readonly string[] = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

export type A11yImpact = 'minor' | 'moderate' | 'serious' | 'critical';

export interface A11yOptions {
  /** axe-core rule tags to run. Replaces the default `WCAG_AA_TAGS`. */
  tags?: readonly string[];
  /** Only scan inside these CSS selectors (default: whole page). */
  include?: string | string[];
  /** Skip elements matching these CSS selectors. */
  exclude?: string | string[];
  /** axe-core rule ids to skip, e.g. `['color-contrast']`. */
  disableRules?: string[];
  /** Drop violations below this impact (default: keep all). */
  minImpact?: A11yImpact;
  /** Pass Playwright's `testInfo` to attach the report as JSON. */
  attachTo?: Pick<TestInfo, 'attach'>;
  /** Attachment name (default `a11y-report`). */
  attachmentName?: string;
  /**
   * Run axe inside the page instead of a second page in the same context.
   * Needed for pages created with `browser.newPage()`. Skips cross-origin iframes.
   */
  legacyMode?: boolean;
  logger?: Logger;
}

export interface A11yNode {
  /** Selector path; frames and shadow roots are joined with ` >> `. */
  target: string;
  html: string;
  failureSummary: string;
}

export interface A11yViolation {
  id: string;
  impact: A11yImpact | null;
  help: string;
  helpUrl: string;
  tags: string[];
  nodes: A11yNode[];
}

export interface A11yReport {
  url: string;
  tags: string[];
  /** Most severe first. */
  violations: A11yViolation[];
  /** Results axe could not decide; these need a manual look and never fail the check. */
  incomplete: A11yViolation[];
  passCount: number;
}

export class A11yAssertionError extends Error {
  constructor(
    message: string,
    readonly report: A11yReport,
  ) {
    super(message);
    this.name = 'A11yAssertionError';
  }
}

// Local mirror of the @axe-core/playwright surface, so the published types
// resolve for consumers that have not installed the optional peer.
interface RawResult {
  id: string;
  impact?: A11yImpact | null;
  help: string;
  helpUrl: string;
  tags: string[];
  nodes: Array<{ target: Array<string | string[]>; html: string; failureSummary?: string }>;
}

interface RawResults {
  url: string;
  violations: RawResult[];
  incomplete: RawResult[];
  passes: RawResult[];
}

interface AxeBuilderLike {
  withTags(tags: string[]): unknown;
  include(selector: string): unknown;
  exclude(selector: string): unknown;
  disableRules(rules: string[]): unknown;
  setLegacyMode(legacyMode?: boolean): unknown;
  analyze(): Promise<RawResults>;
}

type AxeBuilderCtor = new (params: { page: Page }) => AxeBuilderLike;

const IMPACT_ORDER: Record<A11yImpact, number> = { minor: 1, moderate: 2, serious: 3, critical: 4 };
const MAX_NODES_SHOWN = 5;
const MAX_HTML_LENGTH = 160;

// Kept in a variable so bundling playkit does not require the optional peer.
const AXE_PACKAGE = '@axe-core/playwright';

async function loadAxeBuilder(): Promise<AxeBuilderCtor> {
  try {
    const mod: { AxeBuilder: AxeBuilderCtor } = await import(AXE_PACKAGE);
    return mod.AxeBuilder;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (!message.includes(AXE_PACKAGE)) throw err;
    throw new Error(
      `checkA11y: could not load ${AXE_PACKAGE}. Install it with \`npm install -D ${AXE_PACKAGE}\`.`,
      { cause: err },
    );
  }
}

function toList(value: string | string[] | undefined): string[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function rank(impact: A11yImpact | null): number {
  return impact ? IMPACT_ORDER[impact] : 0;
}

function normalize(results: RawResult[]): A11yViolation[] {
  return results
    .map((r) => ({
      id: r.id,
      impact: r.impact ?? null,
      help: r.help,
      helpUrl: r.helpUrl,
      tags: r.tags,
      nodes: r.nodes.map((n) => ({
        target: n.target.flat().join(' >> '),
        html: n.html,
        failureSummary: n.failureSummary ?? '',
      })),
    }))
    .sort((a, b) => rank(b.impact) - rank(a.impact));
}

/**
 * Scan the current page with axe-core and return the report without failing.
 * Requires the optional peer `@axe-core/playwright`.
 */
export async function checkA11y(page: Page, options: A11yOptions = {}): Promise<A11yReport> {
  const tags = [...(options.tags ?? WCAG_AA_TAGS)];
  if (tags.length === 0) {
    throw new Error('checkA11y: `tags` is empty, so no rules would run');
  }
  const log = options.logger ?? createLogger({ name: 'checkA11y' });

  const AxeBuilder = await loadAxeBuilder();
  const builder = new AxeBuilder({ page });
  builder.withTags(tags);
  for (const selector of toList(options.include)) builder.include(selector);
  for (const selector of toList(options.exclude)) builder.exclude(selector);
  if (options.disableRules?.length) builder.disableRules(options.disableRules);
  if (options.legacyMode) builder.setLegacyMode(true);

  const raw = await builder.analyze();
  const minRank = rank(options.minImpact ?? null);
  const report: A11yReport = {
    url: raw.url,
    tags,
    violations: normalize(raw.violations).filter((v) => rank(v.impact) >= minRank),
    incomplete: normalize(raw.incomplete),
    passCount: raw.passes.length,
  };

  log.debug('a11y check finished', {
    url: report.url,
    violations: report.violations.length,
    incomplete: report.incomplete.length,
  });

  if (options.attachTo) {
    await options.attachTo.attach(options.attachmentName ?? 'a11y-report', {
      body: JSON.stringify(report, null, 2),
      contentType: 'application/json',
    });
  }
  return report;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function formatNode(node: A11yNode): string {
  const html = node.html.replace(/\s+/g, ' ').trim();
  const snippet = html.length > MAX_HTML_LENGTH ? `${html.slice(0, MAX_HTML_LENGTH)}…` : html;
  const lines = [`  - ${node.target}`, `    ${snippet}`];
  for (const line of node.failureSummary.split('\n')) {
    if (line.trim()) lines.push(`    ${line}`);
  }
  return lines.join('\n');
}

/** Render a report's violations as readable multi-line text. */
export function formatA11yReport(report: A11yReport): string {
  if (report.violations.length === 0) {
    return `No accessibility violations on ${report.url} (${plural(report.passCount, 'rule')} passed).`;
  }
  const elements = report.violations.reduce((sum, v) => sum + v.nodes.length, 0);
  const header = `Accessibility check failed on ${report.url}: ${plural(report.violations.length, 'violation')} across ${plural(elements, 'element')}.`;
  const blocks = report.violations.map((v) => {
    const lines = [
      `[${v.impact ?? 'unknown'}] ${v.id}: ${v.help} (${plural(v.nodes.length, 'element')})`,
      `  ${v.helpUrl}`,
      ...v.nodes.slice(0, MAX_NODES_SHOWN).map(formatNode),
    ];
    const hidden = v.nodes.length - MAX_NODES_SHOWN;
    if (hidden > 0) lines.push(`  … and ${hidden} more`);
    return lines.join('\n');
  });
  return [header, ...blocks].join('\n\n');
}

/**
 * `checkA11y` + throw an `A11yAssertionError` listing every violation.
 * The report is attached (when `attachTo` is set) before the error is thrown.
 */
export async function assertA11y(page: Page, options?: A11yOptions): Promise<A11yReport> {
  const report = await checkA11y(page, options);
  if (report.violations.length > 0) {
    throw new A11yAssertionError(formatA11yReport(report), report);
  }
  return report;
}
