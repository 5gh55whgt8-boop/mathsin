const token = location.hash.slice(1);
history.replaceState(null, '', location.pathname);
const statusText = document.getElementById('status');
const pay = document.getElementById('pay');
const price = document.getElementById('price');
let paymentResult;

async function request(action, fields = {}) {
  const response = await fetch(`checkout/${action}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, ...fields })
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Checkout is temporarily unavailable.');
  return data;
}

async function verify() {
  pay.disabled = true;
  statusText.textContent = 'Verifying payment…';
  try {
    await request('verify', paymentResult);
    pay.hidden = true;
    statusText.textContent = 'Payment verified. Return to MathLens to see your updated plan.';
  } catch {
    statusText.textContent = 'Payment confirmation is pending. Check your plan in MathLens or retry verification here.';
    pay.textContent = 'Retry verification';
    pay.disabled = false;
  }
}

function loadRazorpay() {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = resolve;
    script.onerror = () => { script.remove(); reject(new Error('Payment checkout could not load.')); };
    document.head.appendChild(script);
  });
}

async function load() {
  try {
    const { keyId, name, paid, order } = await request('session');
    if (paid) {
      statusText.textContent = 'Payment verified. Return to MathLens to see your updated plan.';
      return;
    }
    const amount = new Intl.NumberFormat(undefined, { style: 'currency', currency: order.currency });
    price.textContent = `${amount.format(order.amount / 10 ** amount.resolvedOptions().maximumFractionDigits)} for one month`;
    statusText.textContent = 'One-time payment. Access does not auto-renew.';
    pay.hidden = false;
    pay.onclick = async () => {
      if (paymentResult) return verify();
      pay.disabled = true;
      try {
        await loadRazorpay();
        const checkout = new window.Razorpay({
          key: keyId, name, amount: order.amount, currency: order.currency, order_id: order.id,
          handler: response => { paymentResult = response; verify(); },
          modal: { ondismiss: () => {
            if (paymentResult) return;
            pay.disabled = false;
            statusText.textContent = 'Checkout closed. You can finish payment or return to MathLens.';
          } }
        });
        checkout.on('payment.failed', () => {
          statusText.textContent = 'Payment failed. You can retry this order in Razorpay.';
        });
        checkout.open();
      } catch {
        pay.disabled = false;
        statusText.textContent = 'Checkout could not open. Try again.';
      }
    };
  } catch (error) {
    statusText.textContent = error.message;
  }
}

load();
