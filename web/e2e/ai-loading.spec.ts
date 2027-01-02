import {debugScreenshot} from './helpers/screenshots';
import { ensureAcceptedPlan } from './helpers/acceptedPlan';
import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { signInApi } from './signIn';

const origin = process.env.NUTRITION_TEST_URL ?? 'http://127.0.0.1:5088';
const headers = { Origin: origin, 'X-Nutrition-Request': '1' };
let session: Awaited<ReturnType<APIRequestContext['storageState']>>;

test.beforeAll(async ({ request }) => {
  const response = await signInApi(request, 'test-ai-loading');
  expect(response.ok(), await response.text()).toBeTruthy();
  const state = await (await request.get('/api/state')).json();
  const saved = await request.post('/api/sync', {
    headers,
    data: {
      id: randomUUID(),
      recordId: state.id,
      kind: 'profile',
      expectedRevision: state.profileRevision,
      delete: false,
      data: {
        age: 30,
        dateOfBirth: '1996-03-14',
        heightCm: 170,
        weightKg: 80,
        sex: 'female',
        activity: 1.4,
        goal: 'maintain',
        maintenance: 2500,
        proteinGrams: null,
        resistanceTraining: false,
        pregnancyOrBreastfeeding: false,
        medicalNutrition: false,
        timeZone: 'Asia/Kuala_Lumpur',
        phaseMode: 'open',
        energyAdjustmentPercent: 0,
      },
    },
  });
  expect(saved.ok(), await saved.text()).toBeTruthy();
  await ensureAcceptedPlan(request);
  session = await request.storageState();
});

async function openAnalyze(page: Page) {
  await page.getByRole('button', { name: 'Add entry', exact: true }).first().click();
  await page.getByRole('dialog', { name: 'Add', exact: true }).getByRole('button', { name: 'Log food', exact: true }).click();
  await page.getByRole('button', { name: 'Analyze', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Analyze meal', exact: true })).toBeVisible();
}

test('Describe, Photo, and Label loading states stay calm and aligned across widths and themes', async ({ page, context }) => {
  test.setTimeout(120000);
  await context.addCookies(session.cookies);
  await page.goto('/');
  await openAnalyze(page);

  let releaseScan: (() => void) | null = null;
  await page.route(/\/api\/scans(?:\?.*)?$/, async route => {
    const input = route.request().postDataJSON();
    expect(new URL(route.request().url()).searchParams.get('inline')).toBe(input.mode === 'description' ? 'true' : null);
    await new Promise<void>(resolve => {
      releaseScan = resolve;
    });
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        id: input.id,
        status: 'complete',
        resultJson: JSON.stringify({
          foods: [{
            name: input.mode === 'label' ? 'Label yoghurt' : input.mode === 'photo' ? 'Photo meal' : 'Coconut rice meal',
            quantity: 100,
            unit: 'g',
            calories: 320,
            protein: 14,
            carbs: 42,
            fat: 10,
            fiber: 3,
            notes: 'Estimated',
          }],
          questions: [],
          explanation: 'Review the quantity and nutrients.',
        }),
      }),
    });
  });

  // 1. Describe: what was sent stays readable, with one working line and one sentence under it.
  await page.getByLabel('Meal description and portions', { exact: true }).fill('150 g coconut rice, one egg, sambal, cucumber, peanuts');
  await page.getByRole('button', { name: 'Analyze meal', exact: true }).click();
  await expect(page.locator('.ai-description-field.is-sent textarea')).toHaveValue(/coconut rice/);
  await expect(page.locator('.ai-logging-form .notice')).toHaveCount(0);
  const progress = page.locator('.ai-progress');
  await expect(progress.getByRole('status')).toContainText('Estimating your meal');
  await expect(progress).toContainText('You can leave and return later.');
  await expect(page.getByRole('button', { name: 'Analyzing meal…', exact: true })).toBeVisible();
  // The working line is the only thing that keeps moving; nothing else on the form loops.
  const loops = () => page.locator('.ai-logging-form').evaluate(form => form.getAnimations({ subtree: true })
    .filter(animation => animation.effect?.getTiming().iterations === Infinity)
    .map(animation => (animation as CSSAnimation).animationName));
  expect(await loops()).toEqual(['workingLineRun']);

  for (const width of [390, 768, 1440]) {
    for (const theme of ['light', 'dark']) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(t => { document.documentElement.dataset.theme = t; }, theme);
      await page.waitForTimeout(260);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (width === 390 || width === 1440) {
        // The whole account of the request reads above the action row, with nothing behind it.
        const steps = (await progress.boundingBox())!;
        const submit = (await page.getByRole('button', { name: 'Analyzing meal…', exact: true }).boundingBox())!;
        expect(steps.y + steps.height).toBeLessThanOrEqual(submit.y + 1);
        await debugScreenshot(page,{ path: `artifacts/ai-describe-loading-${width}-${theme}.png` });
      }
    }
  }

  // Reduced motion keeps the line in view and still.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(progress.locator('.working-line')).toBeVisible();
  expect(await loops()).toEqual([]);
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  releaseScan!();
  releaseScan = null;
  await expect(page.getByRole('heading', { name: 'Batch (1 food)' })).toBeVisible();
  await page.getByRole('button', { name: 'Add more food', exact: true }).click();
  await page.getByRole('button', { name: 'Analyze', exact: true }).click();

  // 2. The photo stays the size it was before it was sent, with nothing over it; the words are beside it.
  await page.getByRole('group', { name: 'How would you like to log?', exact: true }).getByRole('button', { name: 'Meal photo', exact: true }).click();
  await page.locator('input[type="file"]').setInputFiles('public/icon-512.png');
  await expect.poll(() => page.locator('.ai-photo-preview img').evaluate((img: HTMLImageElement) => img.complete ? img.naturalWidth : 0)).toBeGreaterThan(0);
  const preview = page.locator('.ai-photo-preview');
  const chosen = (await preview.boundingBox())!;
  await page.getByRole('button', { name: 'Analyze meal', exact: true }).click();
  await expect(progress.getByRole('status')).toContainText('Estimating your meal');
  await expect(preview.locator('img')).toBeVisible();
  await expect(preview.locator(':scope > *')).toHaveCount(1);
  const sent = (await preview.boundingBox())!;
  expect(Math.abs(sent.width - chosen.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(sent.height - chosen.height)).toBeLessThanOrEqual(1);
  expect(await loops()).toEqual(['workingLineRun']);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.waitForTimeout(260);
  const photoOverlap = await page.evaluate(() => {
    const status = document.querySelector('.ai-photo-preview')!.getBoundingClientRect();
    const actions = document.querySelector('.ai-logging-form .modal-actions')!.getBoundingClientRect();
    return status.bottom - actions.top;
  });
  expect(photoOverlap).toBeLessThanOrEqual(1);
  await debugScreenshot(page,{ path: 'artifacts/ai-photo-loading-1440-dark.png' });

  releaseScan!();
  releaseScan = null;
  await expect(page.getByRole('heading', { name: 'Batch (2 foods)' })).toBeVisible();
  // The answer arrives with the photo it came from.
  await expect(page.locator('.ai-result')).toContainText('1 food found');
  await expect(page.locator('.ai-result img')).toBeVisible();
});

test('a meal photo finishes after the page closes and joins the batch once, without logging', async ({ page, context }) => {
  await context.addCookies(session.cookies);
  let scanId = '';
  let submitted = 0;
  let completed = false;
  let polls = 0;
  let directProcessing = 0;
  const resultJson = JSON.stringify({ foods: [{ name: 'Recovered rice bowl', quantity: 100, unit: 'g', calories: 320,
    protein: 14, carbs: 42, fat: 10, fiber: 3, notes: 'Estimated' }], questions: [], explanation: 'Review the portion.' });
  await context.route('**/api/scans', route => {
    submitted++;
    scanId = route.request().postDataJSON().id;
    return route.fulfill({ json: { id: scanId, status: 'queued', background: true } });
  });
  await context.route('**/api/scans/*', route => {
    if (!scanId) return route.fulfill({ status: 404 });
    polls++;
    return route.fulfill({ json: { id: scanId, status: completed ? 'complete' : 'processing', ...(completed ? { resultJson } : {}) } });
  });
  await context.route('**/api/scans/*/process', route => {
    directProcessing++;
    return route.fulfill({ status: 502 });
  });
  await page.goto('/');
  await openAnalyze(page);
  await page.getByRole('button', { name: 'Meal photo', exact: true }).click();
  await page.locator('input[type="file"]').setInputFiles('public/icon-512.png');
  await page.getByRole('button', { name: 'Analyze meal', exact: true }).click();
  await expect.poll(() => polls).toBeGreaterThan(0);
  await page.close();
  completed = true;

  const reopened = await context.newPage();
  await reopened.goto('/');
  const card = reopened.getByRole('region', { name: 'Food estimates' });
  await expect(card).toContainText('1 food ready to log');
  await expect(card).toContainText('Recovered rice bowl');
  await reopened.reload();
  await expect(card).toContainText('1 food ready to log');
  await card.getByRole('button', { name: 'Review batch' }).click();
  await expect(reopened.getByRole('heading', { name: 'Batch (1 food)' })).toBeVisible();
  await expect(reopened.getByText('Recovered rice bowl', { exact: true })).toBeVisible();
  expect(submitted).toBe(1);
  expect(directProcessing).toBe(0);
});
