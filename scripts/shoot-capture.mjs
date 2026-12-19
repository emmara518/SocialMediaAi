import puppeteer from 'puppeteer-core';

const BASE = 'http://127.0.0.1:4173';
const EMAIL = process.env.ADMIN_EMAIL;
const PASSWORD = process.env.ADMIN_PASSWORD;

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--lang=ar-EG'],
});
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
await page.goto(BASE, { waitUntil: 'networkidle2' });
console.log('login', await page.evaluate(async (email, password) => {
  const res = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
  return res.status;
}, EMAIL, PASSWORD));
await page.goto(BASE, { waitUntil: 'networkidle2' });
await new Promise((r) => setTimeout(r, 1200));

async function openDrawer(label) {
  await page.evaluate(() => {
    const b = document.querySelector('button[aria-label="فتح القائمة"]') || document.querySelector('button[aria-label="القائمة"]');
    b?.click();
  });
  await new Promise((r) => setTimeout(r, 500));
  const ok = await page.evaluate((needle) => {
    const target = Array.from(document.querySelectorAll('[role="dialog"] button')).find((n) => (n.textContent || '').includes(needle));
    if (!target) return false;
    target.click();
    return true;
  }, label);
  await new Promise((r) => setTimeout(r, 1800));
  return ok;
}

// Products → first product detail
console.log('products', await openDrawer('المنتجات'));
await page.evaluate(() => {
  const card = Array.from(document.querySelectorAll('button, a, [role="button"]')).find((n) => (n.textContent || '').includes('مزيل الدهون'));
  card?.click();
});
await new Promise((r) => setTimeout(r, 1500));
await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
await new Promise((r) => setTimeout(r, 700));
console.log('cost card', await page.evaluate(() => document.querySelector('[data-testid="cost-capture"]')?.innerText?.slice(0, 200) ?? null));
await page.screenshot({ path: '/downloads/capture-cost-390.png' });

// Orders → first order detail
await page.goto(BASE, { waitUntil: 'networkidle2' });
await new Promise((r) => setTimeout(r, 900));
console.log('orders', await openDrawer('الطلبات'));
const orderPick = await page.evaluate(() => {
  const buttons = Array.from(document.querySelectorAll('button'));
  const row = buttons.find((n) => /#\d/.test(n.textContent || ''));
  if (!row) return { clicked: false, sample: buttons.map((b) => (b.textContent || '').trim().slice(0, 20)).slice(0, 12) };
  row.click();
  return { clicked: true, text: (row.textContent || '').slice(0, 40) };
});
console.log('orderPick', JSON.stringify(orderPick));
await new Promise((r) => setTimeout(r, 1800));
console.log('body after order', await page.evaluate(() => document.body.innerText.slice(0, 200)));
await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
await new Promise((r) => setTimeout(r, 700));
console.log('fulfilment card', await page.evaluate(() => document.querySelector('[data-testid="fulfilment-capture"]')?.innerText?.slice(0, 200) ?? null));
await page.screenshot({ path: '/downloads/capture-fulfilment-390.png' });

// Conversations → first conversation
await page.goto(BASE, { waitUntil: 'networkidle2' });
await new Promise((r) => setTimeout(r, 900));
console.log('chats', await openDrawer('المحادثات'));
const convPick = await page.evaluate(() => {
  const buttons = Array.from(document.querySelectorAll('button'));
  const row = buttons.find((n) => /\d{2}:\d{2}/.test(n.textContent || ''));
  if (!row) return { clicked: false, sample: buttons.map((b) => (b.textContent || '').trim().slice(0, 20)).slice(0, 12) };
  row.click();
  return { clicked: true, text: (row.textContent || '').slice(0, 40) };
});
console.log('convPick', JSON.stringify(convPick));
await new Promise((r) => setTimeout(r, 1800));
console.log('body after conv', await page.evaluate(() => document.body.innerText.slice(0, 200)));
console.log('outcome card', await page.evaluate(() => document.querySelector('[data-testid="outcome-capture"]')?.innerText?.slice(0, 200) ?? null));
await page.screenshot({ path: '/downloads/capture-outcome-390.png' });

await browser.close();
console.log('done');
