// Drives two separate phone-sized browsers and checks each sees the other's changes live.
// Usage: BASE_URL=http://127.0.0.1:3000 node e2e/two-browsers.js [screenshot-folder]
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const base = process.env.BASE_URL || 'http://127.0.0.1:3000';
const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' });
const errors = [];
async function phone() {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, timezoneId: 'Asia/Dhaka' });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/status of 4/.test(m.text()) && errors.push(m.text()));
  return page;
}
const shot = (page, name) => shots && page.screenshot({ path: `${shots}/${name}.png` });
const seat = (page, label, state) => page.getByRole('button', { name: `Seat ${label}, ${state}`, exact: true });
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

try {
  const a = await phone();
  const b = await phone();
  await a.goto(base, { timeout: 120000 });
  await a.getByRole('link', { name: /free/ }).first().waitFor({ timeout: 120000 });
  assert.ok((await overflow(a)) <= 0, 'event list fits the screen');
  await shot(a, '1-events');

  await a.getByRole('button', { name: 'Try the demo' }).click();
  await a.getByText('Live: changes').waitFor();
  await b.goto(a.url());
  await b.getByText('Live: changes').waitFor();

  // Pick two seats that are free right now, so the script can be run again.
  const free = await a.getByRole('button', { name: /, free$/ }).evaluateAll((els) => els.map((e) => e.textContent));
  const [one, two] = free.slice(Math.floor(free.length / 3));

  await seat(a, one, 'free').click();
  await seat(a, two, 'free').click();
  await a.getByRole('button', { name: /^Hold 2 seats/ }).click();
  await a.getByText('are yours for').waitFor();
  const started = Date.now();
  await seat(b, one, 'held by someone else').waitFor();
  console.log(`B saw the hold ${Date.now() - started} ms after A's screen updated`);
  await seat(b, two, 'held by someone else').waitFor();
  assert.ok((await overflow(a)) <= 0, 'seat map fits the screen');
  await shot(a, '2-your-hold');
  await shot(b, '3-other-person-sees-held');

  await a.getByRole('button', { name: 'Go to demo payment' }).click();
  await shot(a, '4-demo-payment');
  await a.getByRole('button', { name: /^Pay .*\(demo\)$/ }).click();
  await a.getByText('nothing charged').waitFor();
  await seat(b, one, 'sold').waitFor();
  console.log('B saw the seats turn sold without reloading');
  await shot(a, '5-booked');

  await a.getByRole('link', { name: 'My tickets', exact: true }).click();
  await a.getByText('demo').first().waitFor();
  await shot(a, '6-my-tickets');

  // Release flows back too.
  await b.getByRole('button', { name: /, free$/ }).first().click();
  const picked = await b.locator('.seat.picked').first().textContent();
  await b.getByRole('button', { name: /^Hold 1 seat/ }).click();
  await b.getByText('are yours for').waitFor();
  await a.goto(b.url());
  await seat(a, picked, 'held by someone else').waitFor();
  await b.getByRole('button', { name: 'Let seats go' }).click();
  await seat(a, picked, 'free').waitFor();
  console.log('A saw the released seat turn free');

  assert.deepEqual(errors, [], 'no browser errors');
  console.log('two-browser check passed');
} finally {
  await browser.close();
}
