import { forgetWorkers, offerAppUpdate } from './helpers/appUpdate';
import { debugScreenshot } from './helpers/screenshots';
import { waitSettled } from './helpers/boundary-support';
import { test, expect, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';

const origin = process.env.NUTRITION_TEST_URL ?? 'http://127.0.0.1:5088';
const headers = { Origin: origin, 'X-Nutrition-Request': '1' };
let session: Awaited<ReturnType<APIRequestContext['storageState']>>;

test.beforeEach(async ({ request, context }) => {
  // A fresh account per test: each one starts with an empty diary.
  const seeded = await request.post('/api/auth/dev-seed', { headers, data: {
    username: 'test-food-estimates', acceptPlan: true, profile: {
      age: 30, dateOfBirth: '1996-03-14', heightCm: 170, weightKg: 80, sex: 'female', activity: 1.4, goal: 'maintain', maintenance: 2500,
      proteinGrams: null, resistanceTraining: false, pregnancyOrBreastfeeding: false, medicalNutrition: false,
      timeZone: 'Asia/Kuala_Lumpur', phaseMode: 'open', energyAdjustmentPercent: 0,
    },
  } });
  expect(seeded.ok(), await seeded.text()).toBeTruthy();
  session = await request.storageState();
  await context.addCookies(session.cookies);
});

const estimate = (name: string, calories: number) => JSON.stringify({
  foods: [{ name, quantity: 1, unit: 'serving', calories, protein: 12, carbs: 40, fat: 9, fiber: null }], questions: [], explanation: '',
});

/** Answers every scan as still running until the test finishes it. */
async function stubScans(context: BrowserContext) {
  const submitted: { id: string; notify: string | undefined }[] = [];
  const answers = new Map<string, object>();
  await context.route('**/api/scans', route => {
    const { id } = route.request().postDataJSON() as { id: string };
    submitted.push({ id, notify: route.request().headers()['x-nutrition-notify-device'] });
    return route.fulfill({ json: { id, status: 'queued', background: true } });
  });
  await context.route('**/api/scans/*', route => {
    const id = new URL(route.request().url()).pathname.split('/').pop()!;
    return route.fulfill({ json: { id, status: 'processing', ...answers.get(id) } });
  });
  return {
    submitted,
    finish: (index: number, resultJson: string) => answers.set(submitted[index].id, { status: 'complete', resultJson }),
    fail: (index: number, error: string) => answers.set(submitted[index].id, { status: 'failed', error }),
  };
}

async function openAnalyze(page: Page) {
  await page.getByRole('button', { name: 'Add entry', exact: true }).first().click();
  await page.getByRole('dialog', { name: 'Add', exact: true }).getByRole('button', { name: 'Log food', exact: true }).click();
  await page.getByRole('button', { name: 'Analyze', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Analyze meal', exact: true })).toBeVisible();
}

async function sendPhoto(page: Page, submitted: { length: number }, count: number) {
  await page.getByRole('button', { name: 'Meal photo', exact: true }).click();
  await page.locator('input[type="file"]').setInputFiles('public/icon-512.png');
  await page.getByRole('button', { name: 'Analyze meal', exact: true }).click();
  await expect.poll(() => submitted.length).toBe(count);
}

const bar = (page: Page) => page.locator('.topbar');
const analyzing = (page: Page) => bar(page).getByRole('status').filter({ hasText: 'Analyzing' });
const line = (page: Page) => bar(page).locator('.working-line');
const spot = (page: Page, name: string) => bar(page).getByRole('button', { name, exact: true });
/** Where the page starts under the bar, once it has come in. Nothing said in the bar may change it. */
const pageTop = async (page: Page) => {
  await waitSettled(page);
  return page.evaluate(() => Math.round(document.querySelector('[data-page-heading]')!.getBoundingClientRect().top + window.scrollY));
};

test('two meals analyzed at once both reach the batch while the person is elsewhere, and neither is logged', async ({ page, context, request }) => {
  const scans = await stubScans(context);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  const top = await pageTop(page);
  await openAnalyze(page);
  await sendPhoto(page, scans.submitted, 1);
  await page.getByRole('button', { name: 'Scan another', exact: true }).click();
  await sendPhoto(page, scans.submitted, 2);
  // The device is named so it can be told, separately from the scan itself.
  expect(scans.submitted[0].notify).toBeTruthy();
  expect(scans.submitted[1].notify).toBe(scans.submitted[0].notify);

  await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(analyzing(page)).toHaveText('Analyzing 2 scans');
  await expect(line(page)).toBeVisible();
  expect(await pageTop(page)).toBe(top);

  scans.finish(1, estimate('Laksa', 600));
  await expect(page.getByText('Laksa added to your batch · 600 kcal')).toBeVisible({ timeout: 45000 });
  await expect(spot(page, 'Review 1 food')).toBeVisible();
  // One is still running, which the line goes on showing and the status goes on saying.
  await expect(line(page)).toBeVisible();
  await expect(analyzing(page)).toHaveText('Analyzing');
  expect(await pageTop(page)).toBe(top);
  scans.finish(0, estimate('Kaya toast', 300));
  await expect(spot(page, 'Review 2 foods')).toBeVisible({ timeout: 45000 });
  await expect(line(page)).toHaveCount(0);
  await expect(analyzing(page)).toHaveCount(0);
  expect(await pageTop(page)).toBe(top);

  // It stays on every page until the foods are logged.
  for (const name of ['Coach', 'Food Log']) {
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name, exact: true }).click();
    await expect(spot(page, 'Review 2 foods')).toBeVisible();
  }
  expect((await (await request.get('/api/state')).json()).entries).toHaveLength(0);
  await spot(page, 'Review 2 foods').click();
  await expect(page.getByRole('heading', { name: 'Batch (2 foods)' })).toBeVisible();
  await page.getByRole('button', { name: 'Log 2 foods', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.food-time-card').getByText('Laksa')).toBeVisible();
  await expect(page.locator('.scan-spot')).toHaveCount(0);
});

test('a label waits for its amount, and a failed scan is opened and discarded', async ({ page, context }) => {
  const scans = await stubScans(context);
  await page.goto('/');
  await openAnalyze(page);
  await sendPhoto(page, scans.submitted, 1);
  await page.getByRole('button', { name: 'Scan another', exact: true }).click();
  await page.getByRole('button', { name: 'Nutrition label', exact: true }).click();
  await page.locator('input[type="file"]').setInputFiles('public/icon-512.png');
  await page.getByRole('button', { name: /^(Analyze|Read) (nutrition )?label$/ }).click();
  await expect.poll(() => scans.submitted.length).toBe(2);
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click();

  scans.fail(0, 'No food is visible in this photo.');
  await expect(spot(page, 'Scan failed')).toBeVisible({ timeout: 45000 });
  scans.finish(1, estimate('Oat milk', 120));
  // Two things to act on share the one place, and each has its line in a list.
  await spot(page, '2 to review').click({ timeout: 45000 });
  const list = page.getByRole('dialog', { name: 'Food to review' });
  await expect(list.getByRole('button', { name: 'Review label', exact: true })).toBeVisible();
  const failed = list.getByRole('button', { name: 'Scan failed', exact: true });
  await expect(failed).toHaveAccessibleDescription('No food is visible in this photo.');
  await failed.click();

  const form = page.getByRole('dialog', { name: 'Photo or label' });
  await expect(form.getByRole('alert')).toContainText('No food is visible in this photo.');
  await form.getByRole('button', { name: 'Discard', exact: true }).click();
  await expect(form.getByRole('alert')).toHaveCount(0);
  await expect(form.getByAltText('Selected meal photo')).toHaveCount(0);
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await spot(page, 'Review label').click();
  await expect(page.getByRole('dialog').getByLabel('Food name', { exact: true })).toHaveValue('Oat milk');
});

test('the top bar keeps its height and its words at every width, beside an app update too, and stays in view', async ({ page, context }) => {
  test.setTimeout(150000);
  const scans = await stubScans(context);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  const widths = [320, 360, 390, 768, 1440];
  const heights = new Map<number, number>();
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    heights.set(width, (await bar(page).boundingBox())!.height);
  }
  await openAnalyze(page);
  await sendPhoto(page, scans.submitted, 1);
  await page.getByRole('button', { name: 'Scan another', exact: true }).click();
  await sendPhoto(page, scans.submitted, 2);
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click();

  const fits = async (shown: ReturnType<typeof spot>, width: number) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    expect((await bar(page).boundingBox())!.height, `bar height at ${width}`).toBe(heights.get(width));
    expect(await shown.evaluate(element => element.scrollWidth <= element.clientWidth), `whole words at ${width}`).toBe(true);
    if (width < 640) {
      const words = (await shown.boundingBox())!, ask = (await bar(page).getByRole('button', { name: 'Ask AI' }).boundingBox())!;
      expect(words.x + words.width).toBeLessThanOrEqual(ask.x);
      const brand = (await bar(page).locator('.topbar-brand').boundingBox())!;
      expect(brand.x + brand.width).toBeLessThanOrEqual(words.x);
    }
  };
  await expect(analyzing(page)).toHaveText('Analyzing 2 scans');
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    await fits(analyzing(page), width);
  }

  scans.finish(0, estimate('Grilled chicken rice with a long descriptive name and extra cucumber', 620));
  await expect(spot(page, 'Review 1 food')).toBeVisible({ timeout: 45000 });
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      await waitSettled(page);
      await fits(spot(page, 'Review 1 food').locator('span'), width);
      expect((await spot(page, 'Review 1 food').boundingBox())!.height).toBeGreaterThanOrEqual(43.99);
      await debugScreenshot(bar(page), { path: test.info().outputPath(`bar-${colorScheme}-${width}.png`) });
    }
  }
  // A new version of the app shares the bar: the food keeps its words, and a narrow phone shows the update as its mark.
  const update = await offerAppUpdate(page);
  // This browser's scrollbar takes 15 px that a phone's does not, so 335 is the room of a 320 px phone.
  for (const width of [335, 360, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await waitSettled(page);
    expect((await bar(page).boundingBox())!.height, `bar height beside an update at ${width}`).toBe(heights.get(width === 335 ? 320 : width));
    expect(await spot(page, 'Review 1 food').locator('span').evaluate(element => element.scrollWidth <= element.clientWidth), `whole words beside an update at ${width}`).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await expect(update.getByText('Update', { exact: true })).toBeVisible({ visible: width > 384 });
    const offered = (await update.boundingBox())!, food = (await spot(page, 'Review 1 food').boundingBox())!;
    expect(Math.min(offered.width, offered.height), `a target at ${width}`).toBeGreaterThanOrEqual(43.99);
    expect(food.x + food.width).toBeLessThanOrEqual(offered.x);
    if (width < 640) expect(offered.x + offered.width).toBeLessThanOrEqual((await bar(page).getByRole('button', { name: 'Ask AI' }).boundingBox())!.x);
    await debugScreenshot(bar(page), { path: test.info().outputPath(`bar-update-${width}.png`) });
  }
  // On a phone the bar goes along as the page scrolls, with the line on its lower edge.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo({ top: 200, behavior: 'instant' }));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  await expect(spot(page, 'Review 1 food')).toBeInViewport({ ratio: 1 });
  await expect(update).toBeInViewport({ ratio: 1 });
  const edge = (await line(page).boundingBox())!, frame = (await bar(page).boundingBox())!;
  expect(Math.abs(edge.y + edge.height - frame.y - frame.height)).toBeLessThanOrEqual(1);
  expect(edge.width).toBeCloseTo(frame.width, 0);
  await spot(page, 'Review 1 food').click();
  await expect(page.getByRole('heading', { name: 'Batch (1 food)' })).toBeVisible();
  await debugScreenshot(page, { path: test.info().outputPath('batch-390.png') });
  await forgetWorkers(page);
});

test('a manual entry saves exactly the amounts it shows while typing and after leaving each field', async ({ page, request }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Add entry', exact: true }).first().click();
  await page.getByRole('dialog', { name: 'Add', exact: true }).getByRole('button', { name: 'Log food', exact: true }).click();
  await page.getByRole('button', { name: 'Manual entry', exact: true }).click();
  const field = (label: string) => page.getByLabel(label, { exact: true });
  await field('Food name').fill('Exact amounts');
  await field('Portion label (optional)').fill('scoop');
  // Typed key by key: rewriting the field part-way would drop or move digits.
  const amounts = { 'Quantity': '1.2345', 'Portion weight (g)': '30.4567', 'Calories (kcal)': '12.34', 'Protein (g)': '1.2345', 'Carbs (g)': '0.004' };
  for (const [label, text] of Object.entries(amounts)) {
    await field(label).clear();
    await field(label).pressSequentially(text);
    await expect(field(label)).toHaveValue(text);
  }
  await field('Food name').focus();
  for (const [label, text] of Object.entries(amounts)) await expect(field(label)).toHaveValue(text);

  await page.getByRole('button', { name: 'Add to batch', exact: true }).click();
  await page.getByRole('button', { name: 'Log 1 food', exact: true }).click();
  const saved = async () => (await (await request.get('/api/state')).json()).entries.find((entry: { name: string }) => entry.name === 'Exact amounts');
  await expect.poll(async () => Boolean(await saved()), { timeout: 45000 }).toBeTruthy();
  expect(await saved()).toMatchObject({ quantity: 1.2345, portionGrams: 30.4567, calories: 12.34, protein: 1.2345, carbs: .004, fat: null });
});

test('rescaling a portion replaces typed nutrients with the scaled figures', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Add entry', exact: true }).first().click();
  await page.getByRole('dialog', { name: 'Add', exact: true }).getByRole('button', { name: 'Log food', exact: true }).click();
  await page.getByRole('button', { name: 'Manual entry', exact: true }).click();
  const field = (label: string) => page.getByLabel(label, { exact: true });
  await field('Calories (kcal)').fill('12.34');
  await field('Protein (g)').fill('1.111');
  await field('Quantity').fill('3');
  await expect(field('Calories (kcal)')).toHaveValue('37');
  await expect(field('Protein (g)')).toHaveValue('3.33');
  await field('Quantity').fill('');
  await expect(field('Quantity')).toHaveValue('');
});
