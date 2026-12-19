import puppeteer from 'puppeteer-core';

const BASE = 'http://127.0.0.1:4173';
const EMAIL = process.env.ADMIN_EMAIL;
const PASSWORD = process.env.ADMIN_PASSWORD;

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--lang=ar-EG'],
});

async function shoot(width, height, name) {
  const page = await browser.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: 2 });
  await page.goto(BASE, { waitUntil: 'networkidle2' });
  // Authenticate through the real API so the session cookie is set.
  const login = await page.evaluate(async (email, password) => {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    return { status: res.status, body: (await res.text()).slice(0, 200) };
  }, EMAIL, PASSWORD);
  console.log(`login ${width}: ${login.status} ${login.body}`);
  await page.goto(BASE, { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 1200));

  // Open the drawer and go to the strategist report screen.
  const opened = await page.evaluate(() => {
    const button =
      document.querySelector('button[aria-label="فتح القائمة"]') ||
      document.querySelector('button[aria-label="القائمة"]');
    if (!button) return false;
    button.click();
    return true;
  });
  if (!opened) {
    const html = await page.content();
    console.log('NO DRAWER BUTTON. body start:', html.slice(0, 400));
  }
  await new Promise((r) => setTimeout(r, 600));
  const clicked = await page.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll('[role="dialog"] button, button'));
    const target = nodes.find((node) => (node.textContent || '').includes('تقرير المستشار'));
    if (!target) return Array.from(nodes).map((n) => (n.textContent || '').trim()).slice(0, 25);
    target.click();
    return true;
  });
  console.log(`nav ${width}:`, JSON.stringify(clicked).slice(0, 500));
  await new Promise((r) => setTimeout(r, 3500));

  const sections = await page.evaluate(() => {
    const text = (sel) => document.querySelector(sel)?.innerText?.slice(0, 400) ?? null;
    return {
      unknowns: text('[data-testid="unknowns-section"]'),
      numbers: text('[data-testid="numbers-section"]'),
      findings: text('[data-testid="findings-section"]'),
      templates: text('[data-testid="templates-section"]'),
    };
  });
  console.log(`sections ${width}:`, JSON.stringify(sections).slice(0, 1600));

  await page.screenshot({ path: `/downloads/strategist-${name}-top.png` });

  // Exercise the three templates so the sections show their arithmetic.
  for (const label of ['احسب السلم', 'احسب الباقة', 'احسب حد الشحن']) {
    await page.evaluate((needle) => {
      const button = Array.from(document.querySelectorAll('button')).find((node) =>
        (node.textContent || '').includes(needle)
      );
      if (button) button.click();
    }, label);
    await new Promise((r) => setTimeout(r, 1400));
  }
  const templateText = await page.evaluate(
    () => document.querySelector('[data-testid="templates-section"]')?.innerText?.slice(0, 700) ?? null
  );
  console.log(`templates ${width}:`, JSON.stringify(templateText));
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight * 0.42));
  await new Promise((r) => setTimeout(r, 600));
  await page.screenshot({ path: `/downloads/strategist-${name}-mid.png` });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await new Promise((r) => setTimeout(r, 600));
  await page.screenshot({ path: `/downloads/strategist-${name}-bottom.png` });
  await page.close();
}

await shoot(390, 844, '390');
await shoot(1440, 900, '1440');
await browser.close();
console.log('done');
