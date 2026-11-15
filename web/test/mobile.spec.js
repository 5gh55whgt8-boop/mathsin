import { test, expect } from '@playwright/test';

const student = { id: '507f1f77bcf86cd799439011', name: 'Student', email: 'student@example.test', plan: 'free', role: 'user' };
const draftKey = '@mathlens/draft/mobile-scan';
const tinyPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j2V8AAAAASUVORK5CYII=', 'base64');

async function resultFixture(page, intercept) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.copiedText = text; } } });
    Object.defineProperty(navigator, 'share', { value: async content => { window.sharedContent = content; } });
  });
  const scan = { _id: 'mobile-scan', title: 'Manager review worksheet', sourceType: 'pdf',
    plainText: '1. Find A ∩ B.', markdown: '1. Find **A ∩ B**.', latex: 'A\\cap B', questions: [],
    visual: { hasVisualContent: true, pageCount: 2, pdfFileId: 'original' } };
  const requests = [];
  await page.route('**/api/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    requests.push({ path, method: request.method(), body: request.postDataJSON() });
    if (intercept && await intercept(route, scan, path)) return;
    if (path.includes('/visual/pages/')) return route.fulfill({ contentType: 'image/png', body: tinyPng });
    if (path.includes('/exports/')) return route.fulfill({ contentType: path.endsWith('/docx')
      ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'application/pdf', body: Buffer.from('fixture-download') });
    if (path.endsWith('/scans/mobile-scan') && request.method() === 'PATCH') Object.assign(scan, request.postDataJSON());
    return route.fulfill({ json: path.includes('/auth/') ? { user: student, token: 'test' }
      : path.endsWith('/workspace/stats') ? { scans: 1, questions: 1, favorites: 0, usage: { aiActions: 0 }, plan: 'free' }
      : path.endsWith('/scans') ? { items: [scan], pages: 1 }
      : path.endsWith('/ai/action') ? { text: 'The intersection contains the elements shared by both sets.' }
      : { scan } });
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('http://127.0.0.1:19006');
  await page.getByLabel('Email address', { exact: true }).fill(student.email);
  await page.getByLabel('Password', { exact: true }).fill('password123');
  await page.getByText('Sign in to workspace', { exact: true }).click();
  await openResult(page);
  return { scan, requests };
}

async function openResult(page) {
  await page.getByRole('tab', { name: /Library|History/ }).click();
  await page.getByRole('button', { name: 'Open Manager review worksheet', exact: true }).click();
  await expect(page.getByRole('img', { name: 'Original page 1' })).toBeVisible();
}

test('mobile result keeps failed overlapping edits across reload and saves before export', async ({ page }) => {
  let releaseFirst;
  const firstGate = new Promise(resolve => { releaseFirst = resolve; });
  let patches = 0, fail = true;
  const { scan } = await resultFixture(page, async (route, current, path) => {
    if (!path.endsWith('/scans/mobile-scan') || route.request().method() !== 'PATCH') return false;
    patches += 1;
    if (patches === 1) await firstGate;
    else if (fail) { await route.fulfill({ status: 503, json: { error: 'Simulated network interruption' } }); return true; }
    Object.assign(current, route.request().postDataJSON());
    await route.fulfill({ json: { scan: current } }); return true;
  });
  await page.getByLabel('Show Text', { exact: true }).click();
  await page.getByLabel('Edit recognized Text').fill('1. First edit.');
  await expect.poll(() => patches).toBe(1);
  await page.getByLabel('Edit recognized Text').fill('1. Latest edit A ∪ B.');
  await page.getByLabel('Show Markdown', { exact: true }).click();
  await page.getByLabel('Edit recognized Markdown').fill('1. **Latest markdown** A ∪ B.');
  // Let the second debounce run while the first request is still in flight.
  await page.waitForTimeout(750);
  releaseFirst();
  await expect(page.getByText('Save failed', { exact: true })).toBeVisible();
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)), draftKey)).toMatchObject({
    plainText: '1. Latest edit A ∪ B.', markdown: '1. **Latest markdown** A ∪ B.', exportRepresentation: 'markdown',
  });
  await page.reload();
  await openResult(page);
  await page.getByLabel('Show Text', { exact: true }).click();
  await expect(page.getByLabel('Edit recognized Text')).toHaveValue('1. Latest edit A ∪ B.');
  await page.getByLabel('Show Markdown', { exact: true }).click();
  await expect(page.getByLabel('Edit recognized Markdown')).toHaveValue('1. **Latest markdown** A ∪ B.');
  fail = false;
  await page.getByRole('button', { name: 'Retry save', exact: true }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.getByLabel('Show Text', { exact: true }).click();
  await page.getByLabel('Edit recognized Text').fill('1. Final edit before export A ∪ B.');
  const downloading = page.waitForEvent('download');
  await page.getByLabel('Export PDF', { exact: true }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('Manager_review_worksheet.pdf');
  expect(scan.plainText).toBe('1. Final edit before export A ∪ B.');
  expect(scan.markdown).toBe('1. **Latest markdown** A ∪ B.');
  await expect.poll(() => page.evaluate(key => localStorage.getItem(key), draftKey)).toBeNull();
  await page.getByLabel('Show Text', { exact: true }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
});

test('mobile preview pagination, AI, Word download and expired-session recovery', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  let expired = false;
  const { requests } = await resultFixture(page, async (route, scan, path) => {
    if (expired && path.endsWith('/auth/me')) {
      await route.fulfill({ status: 401, json: { error: 'Session expired' } }); return true;
    }
    return false;
  });
  expect(requests.filter(r => r.path.includes('/visual/pages/')).length).toBe(1);
  await page.getByText('Next page', { exact: true }).click();
  await expect(page.getByRole('img', { name: 'Original page 2' })).toBeVisible();
  expect(requests.filter(r => r.path.includes('/visual/pages/')).length).toBe(2);
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  expect(await page.evaluate(() => window.copiedText)).toBe('1. Find A ∩ B.');
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  expect(await page.evaluate(() => window.sharedContent.text)).toBe('1. Find A ∩ B.');
  await page.getByLabel('Solve step-by-step', { exact: true }).click();
  await expect(page.getByText('MathLens Solution', { exact: true })).toBeVisible();
  const titleBox = await page.getByText('MathLens Solution', { exact: true }).boundingBox();
  const copyBox = await page.getByRole('button', { name: 'Copy solution', exact: true }).boundingBox();
  expect(titleBox.y + titleBox.height <= copyBox.y || titleBox.x + titleBox.width <= copyBox.x).toBe(true);
  expect(requests.find(r => r.path.endsWith('/ai/action')).body).toMatchObject({ action: 'solve', content: '1. Find A ∩ B.' });
  const downloading = page.waitForEvent('download');
  await page.getByText('Word solution', { exact: true }).click();
  expect((await downloading).suggestedFilename()).toBe('Manager_review_worksheet-solution.docx');
  expect(requests.find(r => r.path.endsWith('/exports/mobile-scan/docx')).body.solution).toContain('intersection');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/mobile-result-360.png', fullPage: true });
  expired = true;
  await page.reload();
  await expect(page.getByText('Sign in to workspace', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('token'))).toBeNull();
  expect(errors).toEqual([]);
});
test('Expo mobile UI smoke at 360px: login, home, library, analytics and profile', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width: 360, height: 800 });
  await page.route('**/api/**', async route => {
    const url = route.request().url();
    const user = { id: '507f1f77bcf86cd799439011', name: 'Student', email: 'student@example.test', plan: 'free', role: 'user' };
    return route.fulfill({ json: url.includes('/auth/') ? { user, token: 'test' } : url.includes('/workspace/stats') ? { scans: 0, questions: 0, favorites: 0, usage: { aiActions: 0 }, plan: 'free' } : { items: [], pages: 1 } });
  });
  await page.goto('http://127.0.0.1:19006');
  await page.getByLabel('Email address', { exact: true }).fill('student@example.test');
  await page.getByLabel('Password', { exact: true }).fill('password123');
  await page.getByText('Sign in to workspace', { exact: true }).click();
  await expect(page.getByText('No scans recorded yet')).toBeVisible();
  const tab = await page.getByRole('tab', { name: /Profile/ }).boundingBox();
  expect(tab.y + tab.height).toBeLessThanOrEqual(800);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/mobile-home-360.png', fullPage: true });
  await page.getByRole('tab', { name: /Library|History/ }).click();
  await expect(page.getByText('Your library is empty')).toBeVisible();
  await page.getByRole('tab', { name: /Workspace/ }).click();
  await expect(page.getByText('Workspace Analytics')).toBeVisible();
  await page.getByRole('tab', { name: /Profile/ }).click();
  await expect(page.getByText('Account credentials')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/mobile-profile-360.png', fullPage: true });
  expect(errors).toEqual([]);
});
