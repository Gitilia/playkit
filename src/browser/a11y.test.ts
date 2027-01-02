import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Page } from '@playwright/test';
import {
  A11yAssertionError,
  WCAG_AA_TAGS,
  assertA11y,
  checkA11y,
  formatA11yReport,
} from './a11y.js';

const axe = vi.hoisted(() => ({
  calls: [] as Array<[string, unknown]>,
  results: {} as Record<string, unknown>,
}));

vi.mock('@axe-core/playwright', () => {
  class AxeBuilder {
    constructor(params: unknown) {
      axe.calls.push(['new', params]);
    }
    withTags(tags: unknown) {
      axe.calls.push(['withTags', tags]);
    }
    include(selector: unknown) {
      axe.calls.push(['include', selector]);
    }
    exclude(selector: unknown) {
      axe.calls.push(['exclude', selector]);
    }
    disableRules(rules: unknown) {
      axe.calls.push(['disableRules', rules]);
    }
    setLegacyMode(on: unknown) {
      axe.calls.push(['setLegacyMode', on]);
    }
    async analyze() {
      return axe.results;
    }
  }
  return { AxeBuilder };
});

const page = {} as Page;
const url = 'https://app.example.com/';

function node(target: Array<string | string[]> = ['#logo']) {
  return {
    target,
    html: '<img id="logo"\n  src="logo.png">',
    failureSummary: 'Fix any of the following:\n  Element does not have an alt attribute',
  };
}

function result(id: string, impact: string | null, nodes = [node()]) {
  return {
    id,
    impact,
    help: `Help for ${id}`,
    helpUrl: `https://dequeuniversity.com/rules/axe/4.13/${id}`,
    description: 'dropped',
    tags: ['wcag2a'],
    nodes,
  };
}

function setResults(violations: unknown[] = [], incomplete: unknown[] = []) {
  axe.results = { url, violations, incomplete, passes: [result('html-has-lang', null)], inapplicable: [] };
}

beforeEach(() => {
  axe.calls = [];
  setResults();
});

describe('checkA11y', () => {
  it('scans the whole page against WCAG 2.x A/AA by default', async () => {
    const report = await checkA11y(page);
    expect(axe.calls).toEqual([
      ['new', { page }],
      ['withTags', ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']],
    ]);
    expect(report).toEqual({ url, tags: [...WCAG_AA_TAGS], violations: [], incomplete: [], passCount: 1 });
  });

  it('forwards tags, include, exclude, disableRules and legacyMode', async () => {
    const report = await checkA11y(page, {
      tags: ['wcag2a'],
      include: 'main',
      exclude: ['#chat', '.ads'],
      disableRules: ['color-contrast'],
      legacyMode: true,
    });
    expect(axe.calls.slice(1)).toEqual([
      ['withTags', ['wcag2a']],
      ['include', 'main'],
      ['exclude', '#chat'],
      ['exclude', '.ads'],
      ['disableRules', ['color-contrast']],
      ['setLegacyMode', true],
    ]);
    expect(report.tags).toEqual(['wcag2a']);
  });

  it('rejects an empty tag list', async () => {
    await expect(checkA11y(page, { tags: [] })).rejects.toThrow(/`tags` is empty/);
    expect(axe.calls).toEqual([]);
  });

  it('sorts violations by impact and flattens frame and shadow targets', async () => {
    setResults(
      [
        result('a', 'minor'),
        result('b', null),
        result('c', 'critical', [node(['iframe', ['my-app', 'button']])]),
        result('d', 'serious'),
      ],
      [result('color-contrast', 'serious')],
    );
    const report = await checkA11y(page);
    expect(report.violations.map((v) => v.id)).toEqual(['c', 'd', 'a', 'b']);
    expect(report.violations[0].nodes[0].target).toBe('iframe >> my-app >> button');
    expect(report.violations[0]).not.toHaveProperty('description');
    expect(report.incomplete.map((v) => v.id)).toEqual(['color-contrast']);
  });

  it('drops violations below minImpact', async () => {
    setResults([result('a', 'moderate'), result('b', 'serious'), result('c', 'critical')]);
    const report = await checkA11y(page, { minImpact: 'serious' });
    expect(report.violations.map((v) => v.id)).toEqual(['c', 'b']);
  });

  it('attaches the report as JSON when attachTo is set', async () => {
    const attach = vi.fn(async () => undefined);
    const report = await checkA11y(page, { attachTo: { attach } });
    expect(attach).toHaveBeenCalledWith('a11y-report', {
      body: JSON.stringify(report, null, 2),
      contentType: 'application/json',
    });
    await checkA11y(page, { attachTo: { attach }, attachmentName: 'home' });
    expect(attach).toHaveBeenLastCalledWith('home', expect.anything());
  });
});

describe('formatA11yReport', () => {
  it('describes a clean page', async () => {
    expect(formatA11yReport(await checkA11y(page))).toBe(
      `No accessibility violations on ${url} (1 rule passed).`,
    );
  });

  it('lists impact, rule, help link, target, html and fix', async () => {
    setResults([result('image-alt', 'critical')]);
    expect(formatA11yReport(await checkA11y(page))).toBe(
      [
        `Accessibility check failed on ${url}: 1 violation across 1 element.`,
        '',
        '[critical] image-alt: Help for image-alt (1 element)',
        '  https://dequeuniversity.com/rules/axe/4.13/image-alt',
        '  - #logo',
        '    <img id="logo" src="logo.png">',
        '    Fix any of the following:',
        '      Element does not have an alt attribute',
      ].join('\n'),
    );
  });

  it('caps listed elements and truncates long html', async () => {
    const nodes = Array.from({ length: 7 }, (_, i) => ({
      ...node([`#n${i}`]),
      html: `<div>${'x'.repeat(300)}</div>`,
    }));
    setResults([result('label', null, nodes)]);
    const text = formatA11yReport(await checkA11y(page));
    expect(text).toContain('[unknown] label: Help for label (7 elements)');
    expect(text).toContain('#n4');
    expect(text).not.toContain('#n5');
    expect(text).toContain('… and 2 more');
    expect(text).not.toContain('x'.repeat(200));
  });
});

describe('assertA11y', () => {
  it('returns the report when only incomplete results exist', async () => {
    setResults([], [result('color-contrast', 'serious')]);
    await expect(assertA11y(page)).resolves.toMatchObject({ violations: [] });
  });

  it('attaches the report, then throws with the formatted violations', async () => {
    setResults([result('image-alt', 'critical')]);
    const attach = vi.fn(async () => undefined);
    const err = await assertA11y(page, { attachTo: { attach } }).catch((e: unknown) => e);
    expect(attach).toHaveBeenCalledOnce();
    expect(err).toBeInstanceOf(A11yAssertionError);
    const failure = err as A11yAssertionError;
    expect(failure.report.violations[0].id).toBe('image-alt');
    expect(failure.message).toBe(formatA11yReport(failure.report));
  });
});
