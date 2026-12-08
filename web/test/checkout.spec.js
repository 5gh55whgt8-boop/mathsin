import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const file = name => fileURLToPath(new URL(`../../backend/src/checkout/${name}`, import.meta.url));

test('hosted checkout reuses an order after cancellation and retries verification without another payment', async ({ page }) => {
  let opens = 0, verifies = 0;
  await page.exposeFunction('recordCheckoutOpen', () => { opens += 1; });
  await page.route('**/api/billing/checkout', route => route.fulfill({ path: file('index.html'), contentType: 'text/html' }));
  await page.route('**/api/billing/checkout/script', route => route.fulfill({ path: file('checkout.js'), contentType: 'text/javascript' }));
  await page.route('**/api/billing/checkout/session', async route => {
    expect(route.request().postDataJSON()).toEqual({ token: 'checkout-fixture' });
    await route.fulfill({ json: { keyId: 'rzp_test_fixture', name: 'MathLens AI', paid: false,
      order: { id: 'order_Test', amount: 39900, currency: 'INR' } } });
  });
  await page.route('https://checkout.razorpay.com/v1/checkout.js', route => route.fulfill({
    contentType: 'text/javascript',
    body: `window.Razorpay = class {
      constructor(options) { this.options = options; window.checkoutFixture = this; }
      on(event, handler) { this[event] = handler; }
      open() { window.recordCheckoutOpen(); }
    };`,
  }));
  await page.route('**/api/billing/checkout/verify', async route => {
    expect(route.request().postDataJSON()).toMatchObject({ token: 'checkout-fixture', razorpay_order_id: 'order_Test' });
    verifies += 1;
    await route.fulfill({ status: verifies === 1 ? 503 : 200, json: { paid: verifies > 1 } });
  });

  await page.goto('/api/billing/checkout#checkout-fixture');
  await expect(page.getByText(/399.*for one month/)).toBeVisible();
  expect(new URL(page.url()).hash).toBe('');
  const button = page.getByRole('button', { name: 'Continue to payment' });
  await button.click();
  await expect.poll(() => opens).toBe(1);
  await page.evaluate(() => window.checkoutFixture['payment.failed']());
  await expect(page.getByRole('status')).toContainText('Payment failed');
  await page.evaluate(() => window.checkoutFixture.options.modal.ondismiss());
  await expect(page.getByRole('status')).toContainText('Checkout closed');
  await button.click();
  await expect.poll(() => opens).toBe(2);
  await page.evaluate(() => window.checkoutFixture.options.handler({
    razorpay_payment_id: 'pay_Test', razorpay_order_id: window.checkoutFixture.options.order_id, razorpay_signature: 'signature'
  }));
  await page.getByRole('button', { name: 'Retry verification' }).click();
  await expect(page.getByRole('status')).toContainText('Payment verified');
  expect(opens).toBe(2);
  expect(verifies).toBe(2);
});
