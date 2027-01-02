import { test, expect } from '@playwright/test';
import { A11yAssertionError, assertA11y, checkA11y } from '../../src/index.js';

const FAILING_RULES = ['button-name', 'color-contrast', 'image-alt'];

test.describe('playkit selftest — a11y helpers', () => {
  test('passing fixture has no violations', async ({ page }, testInfo) => {
    await page.goto('/a11y/pass');
    const report = await assertA11y(page, { attachTo: testInfo });
    expect(report.violations).toEqual([]);
    expect(report.passCount).toBeGreaterThan(0);
    expect(testInfo.attachments.map((a) => a.name)).toContain('a11y-report');
  });

  test('failing fixture throws a readable report', async ({ page }, testInfo) => {
    await page.goto('/a11y/fail');
    const err = await assertA11y(page, { attachTo: testInfo }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(A11yAssertionError);

    const { message, report } = err as A11yAssertionError;
    expect(report.violations.map((v) => v.id).sort()).toEqual(FAILING_RULES);
    expect(report.violations[0].impact).toBe('critical');
    expect(message).toContain('3 violations across 3 elements');
    expect(message).toContain('[critical] image-alt');
    expect(message).toContain('#logo');

    const attached = testInfo.attachments.find((a) => a.name === 'a11y-report');
    expect(JSON.parse(String(attached?.body))).toEqual(report);
  });

  test('include, exclude, disableRules and tags narrow the scan', async ({ page }) => {
    await page.goto('/a11y/fail');
    await assertA11y(page, { include: '#clean' });
    await assertA11y(page, { exclude: '#broken' });
    await assertA11y(page, { disableRules: FAILING_RULES });

    const levelA = await checkA11y(page, { tags: ['wcag2a'], legacyMode: true });
    expect(levelA.violations.map((v) => v.id).sort()).toEqual(['button-name', 'image-alt']);
  });
});
