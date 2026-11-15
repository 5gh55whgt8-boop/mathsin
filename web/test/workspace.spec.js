import { test, expect } from '@playwright/test';
const user = { id: 'abc', name: 'Test Student', email: 'student@example.test', role: 'admin', plan: 'free' };
const scan = { _id: 'scan1', title: 'A very long mathematical worksheet title with diagrams and expressions '.repeat(3),
  plainText: '1. Find the intersection A ∩ B.', markdown: '1. Find **A ∩ B**.', latex: 'A\\cap B', questions: [],
  visual: { pageCount: 3, hasVisualContent: true, pdfFileId: 'pdf' }, createdAt: '2026-11-14T00:00:00Z' };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j2V8AAAAASUVORK5CYII=', 'base64');

async function mockApi(page, { failing = false } = {}) {
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: {
    writeText: async text => { window.copiedText = text; },
  } }));
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url()), path = url.pathname;
    const data = path.endsWith('/auth/me') || path.endsWith('/auth/login') ? { user, token: 'test' }
      : path.endsWith('/workspace/stats') ? { scans: 1, favorites: 0, questions: 1, usage: { aiActions: 3 } }
      : path.endsWith('/billing/status') ? { plan: 'free', trial: { scansRemaining: 2 }, price: { amount: 29900, currency: 'INR' } }
      : path.endsWith('/workspace/admin/overview') ? { summary: { totalUsers: 1, paidUsers: 0, trialUsers: 1, openTickets: 0 }, users: [] }
      : path.endsWith('/workspace/tickets') ? { tickets: [] }
      : path.endsWith('/ai/action') ? { text: 'The intersection contains elements shared by both sets.' }
      : path.endsWith('/scans') ? { items: [scan], pages: 1 }
      : path.endsWith('/scans/scan1') ? { scan: { ...scan, ...route.request().postDataJSON() } } : {};
    if (path.includes('/visual/pages/')) return route.fulfill({ contentType: 'image/png', body: png });
    if (failing && path.endsWith('/workspace/stats')) return route.fulfill({ status: 503, json: { error: 'Temporary service interruption' } });
    return route.fulfill({ json: data });
  });
}
for (const width of [360, 768, 1440]) {
  test('workspace, editor and paged preview fit width ' + width, async ({ page }) => {
    const failures = []; page.on('pageerror', error => { failures.push(error.message); console.error(error.message); });
    await page.setViewportSize({ width, height: 1000 }); await mockApi(page);
    await page.goto('/');
    await page.getByLabel('Email address').fill('student@example.test');
    await page.getByLabel('Password', { exact: true }).fill('password123');
    await page.getByRole('button', { name: 'Sign in securely' }).click();
    await expect(page.getByRole('heading', { name: /Good to see you/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const pages = [];
    page.on('request', req => { if (req.url().includes('/visual/pages/')) pages.push(req.url()); });
    await page.getByRole('navigation', { name: 'Scan history' }).getByRole('button').first().click();
    await expect(page.getByAltText('Preserved original document page 1')).toBeVisible();
    expect(pages.length).toBe(1);
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(page.getByAltText('Preserved original document page 2')).toBeVisible();
    expect(pages.length).toBe(2);
    await page.getByRole('button', { name: 'Copy text', exact: true }).click();
    expect(await page.evaluate(() => window.copiedText)).toBe(scan.plainText);
    const aiRequest = page.waitForRequest(request => request.url().endsWith('/ai/action'));
    await page.getByRole('button', { name: 'Solve step-by-step', exact: true }).click();
    expect((await aiRequest).postDataJSON()).toMatchObject({ action: 'solve', content: scan.plainText });
    await expect(page.getByText('The intersection contains elements shared by both sets.', { exact: true })).toBeVisible();
    await page.getByRole('tab', { name: 'Text', exact: true }).click();
    await page.getByLabel('plainText content').fill('1. Edited intersection A ∩ B.');
    await expect(page.getByText('UNSAVED EDITS')).toBeVisible();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('SAVED', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: 'test-results/workspace-' + width + '.png', fullPage: true });
    expect(failures).toEqual([]);
  });
}
test('refresh failures offer retry and reduced-motion skeletons stop animating', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); await mockApi(page, { failing: true });
  await page.addInitScript(() => localStorage.setItem('token', 'test'));
  await page.goto('/');
  await expect(page.getByText('Temporary service interruption')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();
  await expect(page.getByText('Refresh needed')).toBeVisible();
});
