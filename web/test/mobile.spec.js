import { test, expect } from '@playwright/test';

const student = { id: '507f1f77bcf86cd799439011', name: 'Student', email: 'student@example.test', plan: 'free', role: 'user' };
const draftKey = '@mathlens/draft/mobile-scan';
const tinyPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j2V8AAAAASUVORK5CYII=', 'base64');

async function resultFixture(page, intercept, { open = true } = {}) {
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
  if (open) await openResult(page);
  return { scan, requests };
}

test('mobile keeps Scan centered and refreshes real billing states on Profile', async ({ page }, testInfo) => {
  let paid = false;
  await resultFixture(page, async (route, _scan, path) => {
    if (!path.endsWith('/billing/status')) return false;
    await route.fulfill({ json: {
      plan: paid ? 'pro' : 'free', unlimitedAccess: paid, checkoutEnabled: true, freeScanLimit: 5,
      trial: { scanLimit: 5, scansUsed: 4, scansRemaining: 1, expired: false },
      usage: { aiActions: 7 }, price: { amount: 39900, currency: 'INR', interval: 'month' },
      subscription: paid ? { status: 'active', currentPeriodEnd: '2027-03-01T00:00:00Z' } : { status: 'trialing' }
    } });
    return true;
  }, { open: false });
  const scan = page.getByRole('tab', { name: 'Scan, primary action' });
  for (const width of [320, 360, 390, 412, 768]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(scan).toBeVisible();
    const box = await scan.boundingBox();
    expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThanOrEqual(2);
    expect(box.height).toBeGreaterThanOrEqual(44);
    const circle = await scan.getByTestId('scan-tab-icon').first().boundingBox();
    expect(circle.width).toBeGreaterThanOrEqual(36);
    expect(circle.height).toBeLessThanOrEqual(40);
    expect(Math.abs(circle.x + circle.width / 2 - width / 2)).toBeLessThanOrEqual(2);
    expect(circle.y + circle.height).toBeLessThanOrEqual(box.y + box.height);
  }
  await expect(scan.getByText('Scan', { exact: true })).toBeVisible();
  await scan.click();
  await expect(page.getByText('Capture & Analyze')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('scan-navigation.png') });
  const profile = page.getByRole('tab', { name: /Profile/ });
  await profile.click();
  await expect(page.getByText('4 used of 5 • shared allowance')).toBeVisible();
  await expect(page.getByText(/399.*for one month/).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Upgrade to Pro' })).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath('profile-free.png') });
  paid = true;
  await scan.click();
  await profile.click();
  await expect(page.getByText('Unlimited', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Upgrade to Pro' })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('profile-paid.png') });
});

async function openResult(page) {
  await page.getByRole('tab', { name: /^Library\b/ }).click();
  await page.getByRole('button', { name: 'Open Manager review worksheet', exact: true }).click();
  await expect(page.getByRole('img', { name: 'Original page 1' })).toBeVisible();
}

test('mobile Home opens the scanner and recent work after retrying a failed history request', async ({ page }, testInfo) => {
  let failRecent = true;
  await resultFixture(page, async (route, scan, path) => {
    if (!path.endsWith('/scans') || !new URL(route.request().url()).searchParams.has('limit')) return false;
    if (failRecent) {
      await route.fulfill({ status: 503, json: { error: 'Temporarily unavailable' } });
    } else {
      await route.fulfill({ json: { items: [
        { ...scan, createdAt: new Date().toISOString() },
        { _id: 'equation', title: 'Quadratic functions', sourceType: 'image', plainText: 'Find the roots of x² + 2x − 3.' },
        { _id: 'notes', title: 'Geometry notes', sourceType: 'document', plainText: 'Area of a triangle' },
      ] } });
    }
    return true;
  }, { open: false });
  const scanner = page.getByRole('button', { name: 'Open scanner' });
  await expect(scanner).toBeInViewport();
  failRecent = false;
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  const recent = page.getByRole('button', { name: 'Open Manager review worksheet' });
  for (const width of [320, 360, 390, 412, 768]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(recent).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: testInfo.outputPath('home.png') });
  await scanner.click();
  await expect(page.getByText('Capture & Analyze')).toBeVisible();
  const home = page.getByRole('tab', { name: 'Home', exact: true });
  await home.click();
  await page.getByRole('button', { name: 'View library' }).click();
  await expect(page.getByPlaceholder('Search equations, formulas or tags')).toBeVisible();
  await home.click();
  await recent.click();
  await expect(page.getByRole('img', { name: 'Original page 1' })).toBeVisible();
});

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
test('Expo mobile UI smoke at 360px: login, home, history, analytics and profile', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width: 360, height: 800 });
  await page.route('**/api/**', async route => {
    const url = route.request().url();
    const user = { id: '507f1f77bcf86cd799439011', name: 'Student', email: 'student@example.test', plan: 'free', role: 'user' };
    return route.fulfill({ json: url.includes('/auth/') ? { user, token: 'test' }
      : url.includes('/workspace/stats') ? { scans: 0, questions: 0, favorites: 0, usage: { aiActions: 0 }, plan: 'free' }
      : url.includes('/billing/status') ? { plan: 'free', trial: { scanLimit: 5, scansUsed: 0, scansRemaining: 5 } }
      : { items: [], pages: 1 } });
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
  await page.getByRole('tab', { name: /^Library\b/ }).click();
  await expect(page.getByText('Your scan history is empty')).toBeVisible();
  await page.getByRole('tab', { name: /Workspace/ }).click();
  await expect(page.getByText('Workspace Analytics')).toBeVisible();
  await page.getByRole('tab', { name: /Profile/ }).click();
  await expect(page.getByText('Scans and document imports', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/mobile-profile-360.png', fullPage: true });
  expect(errors).toEqual([]);
});

test('appearance follows the device and keeps a manual choice across navigation and reload', async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await resultFixture(page, undefined, { open: false });
  const profile = page.getByRole('tab', { name: 'Profile', exact: true });
  const greeting = page.getByRole('heading', { name: /Good (morning|afternoon|evening)/ });
  await expect(greeting).toHaveCSS('color', 'rgb(241, 245, 249)');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(greeting).toHaveCSS('color', 'rgb(16, 20, 38)');
  await profile.click();
  await page.getByRole('radio', { name: 'Dark' }).click();
  await expect(page.getByRole('radio', { name: 'Dark' })).toBeChecked();
  await page.reload();
  await expect(greeting).toHaveCSS('color', 'rgb(241, 245, 249)');
  await page.screenshot({ path: testInfo.outputPath('dark-home.png') });
  for (const [tab, heading] of [['Scan, primary action', 'Capture & Analyze'], ['Workspace', 'Workspace Analytics'], ['Library', 'Scan history']]) {
    await page.getByRole('tab', { name: tab, exact: true }).click();
    await expect(page.getByText(heading, { exact: true })).toHaveCSS('color', 'rgb(241, 245, 249)');
  }
  await page.getByRole('button', { name: 'Open Manager review worksheet', exact: true }).click();
  await expect(page.getByText('Scan content', { exact: true })).toHaveCSS('color', 'rgb(241, 245, 249)');
  await page.reload();
  await profile.click();
  await page.getByRole('radio', { name: 'Light' }).click();
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.getByRole('tab', { name: 'Home', exact: true }).click();
  await expect(greeting).toHaveCSS('color', 'rgb(16, 20, 38)');
});

test('all five destinations share label and icon alignment in both themes', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resultFixture(page, async (route, scan, path) => {
    if (path.endsWith('/workspace/stats')) {
      await route.fulfill({ json: { scans: 4, favorites: 1, questions: 8, usage: { aiActions: 2 },
        activity: [0,1,0,1,0,2,0].map((count, i) => ({ date: '2026-12-0' + (i+1), count })) } });
      return true;
    }
    if (!path.endsWith('/billing/status')) return false;
    await route.fulfill({ json: { plan: 'free', unlimitedAccess: false, trial: { scanLimit: 5, scansUsed: 2, scansRemaining: 3 }, price: { amount: 39900, currency: 'INR' }, checkoutEnabled: true, usage: { aiActions: 2 } } });
    return true;
  }, { open: false });
  const labels = ['Home', 'Library', 'Scan', 'Workspace', 'Profile'];
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const [i, label] of labels.entries()) {
      const width = [320, 360, 390, 412, 768][i];
      await page.setViewportSize({ width, height: 840 });
      const tabs = page.getByRole('tablist').getByRole('tab');
      await tabs.nth(i).click();
      const boxes = await Promise.all(labels.map((title, j) => tabs.nth(j).getByText(title, { exact: true }).boundingBox()));
      expect(Math.max(...boxes.map(b => b.y)) - Math.min(...boxes.map(b => b.y))).toBeLessThanOrEqual(1);
      for (const [j, title] of labels.entries()) {
        const fits = await tabs.nth(j).getByText(title, { exact: true }).evaluate(el => el.scrollWidth <= el.clientWidth + 1);
        expect(fits).toBe(true);
      }
      if (label === 'Workspace') await expect(page.getByText('Select a day', { exact: false })).toBeVisible();
      if (label === 'Profile') await expect(page.getByRole('button', { name: 'Upgrade to Pro' })).toBeVisible();
      const scan = await tabs.nth(2).getByTestId('scan-tab-icon').first().boundingBox();
      expect(Math.abs(scan.x + scan.width / 2 - width / 2)).toBeLessThanOrEqual(2);
      await page.screenshot({ path: testInfo.outputPath(scheme + '-' + label + '.png') });
    }
  }
});

test('Library actions update the document, and deletion requires confirmation', async ({ page }) => {
  let deleted = false;
  await resultFixture(page, async (route, scan, path) => {
    if (path.endsWith('/scans/mobile-scan') && route.request().method() === 'DELETE') {
      deleted = true;
      await route.fulfill({ json: { ok: true } }); return true;
    }
    if (deleted && path.endsWith('/scans')) {
      await route.fulfill({ json: { items: [], pages: 1 } }); return true;
    }
    return false;
  }, { open: false });
  await page.getByRole('tab', { name: 'Library' }).click();
  const options = name => page.getByRole('button', { name: 'Options for ' + name });
  await options('Manager review worksheet').click();
  await page.getByLabel('Document title', { exact: true }).fill('Algebra revision');
  await page.getByRole('button', { name: 'Save title' }).click();
  await options('Algebra revision').click();
  await page.getByRole('button', { name: 'Star document' }).click();
  await options('Algebra revision').click();
  await expect(page.getByRole('button', { name: 'Remove star' })).toBeVisible();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  expect(deleted).toBe(false);
  await page.getByRole('button', { name: 'Delete document', exact: true }).click();
  await expect(page.getByText('Your scan history is empty')).toBeVisible();
  expect(deleted).toBe(true);
});

test('registration, verification and confirmed sign out', async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({ json: { user: student, token: 'test', email: student.email, items: [] } }));
  await page.goto('http://127.0.0.1:19006');
  await page.getByRole('button', { name: 'Create a new account' }).click();
  await page.getByLabel('Full name', { exact: true }).fill(student.name);
  await page.getByRole('textbox', { name: 'Email address', exact: true }).fill(student.email);
  await page.getByPlaceholder('At least 8 characters').fill('password123');
  await page.getByRole('button', { name: 'Create workspace account' }).click();
  await page.getByLabel('Verification code', { exact: true }).fill('123456');
  await page.getByRole('button', { name: 'Verify and continue' }).click();
  await expect(page.getByRole('tab', { name: 'Home' })).toBeVisible();
  await page.route('**/api/billing/status', route => route.fulfill({ status: 503, json: { error: 'Unavailable' } }));
  await page.getByRole('tab', { name: 'Profile' }).click();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Sign in to workspace' })).toBeVisible();
});
