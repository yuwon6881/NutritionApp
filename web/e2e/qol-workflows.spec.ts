import { expect, test } from '@playwright/test';
import { mockNativeDevice } from './helpers/nativeDevice';
import { seedMobileUser, todayInTestZone } from './helpers/seed';
import {openSettingsSection} from './helpers/settings';

const SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

test.describe('quality of life workflows', () => {
  test('dashboard shortcuts, remaining macros/fiber, and quick add optional macros & label', async ({ page, request, context }) => {
    const session = await seedMobileUser(request, 'qol-diary', [
      { name: 'Chicken bowl', time: '12:00', calories: 550, protein: 45, carbs: 50, fat: 15, fiber: 8 },
    ]);
    await context.addCookies(session.cookies);

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible({ timeout: 30000 });

    const macrosCard = page.locator('.today-nutrition-card .macros');
    await expect(macrosCard).toContainText(/\d+\s+g\s+(?:left|over)|On target/);
    await expect(macrosCard).not.toContainText('Fiber');

    await page.getByRole('button', { name: /^Trend weight: / }).click();
    await page.getByRole('button', { name: 'Add weigh-in', exact: true }).first().click();
    const weightDialog = page.getByRole('dialog');
    await expect(weightDialog.getByRole('heading', { name: /Log weight|Edit weigh-in/ })).toBeVisible();
    await expect(weightDialog.getByRole('button', { name: /Decrease weight|Increase weight/ })).toHaveCount(0);
    await weightDialog.getByRole('button', { name: 'Close' }).click();
    await page.getByRole('button', { name: 'Back to Dashboard', exact: true }).click();

    await page.getByRole('button', { name: 'Log food from Dashboard', exact: true }).click();
    const foodDialog = page.getByRole('dialog');
    await expect(foodDialog).toBeVisible();
    await foodDialog.getByRole('button', { name: 'Quick add', exact: true }).click();

    await foodDialog.getByLabel(/Calories/).fill('420');
    await foodDialog.getByLabel('Name',{exact:true}).fill('Afternoon shake');
    await foodDialog.getByRole('button', { name: 'Macros', exact: true }).click();
    await foodDialog.getByLabel('Protein (g)').fill('30');
    await foodDialog.getByLabel('Carbs (g)').fill('18');
    await foodDialog.getByLabel('Fat (g)').fill('6');
    await foodDialog.getByRole('button', { name: 'Add entry', exact: true }).click();

    await expect(foodDialog).toBeHidden();
    await expect(macrosCard).toContainText('Protein: 75 g logged of 130 g, 55 g left');

    await page.getByRole('button', { name: 'Food Log', exact: true }).first().click();
    await expect(page.locator('.food-day-summary')).toBeVisible();
    await expect(page.getByText('Afternoon shake', { exact: true })).toBeVisible();
    await expect(page.locator('.food-day-nutrients')).toContainText(/\d+\s+g\s+(?:left|over)|On target/);
    await expect(page.locator('.food-day-status-text')).toContainText(/Fiber\s*8 g/);
  });

  test('coach plan step jumps stay outside progress chrome and body copy stays explicit', async ({ page, request, context }) => {
    const session = await seedMobileUser(request, 'qol-coach-body', []);
    await context.addCookies(session.cookies);

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible({ timeout: 30000 });

    await page.getByRole('button', { name: 'Coach', exact: true }).last().click();
    await expect(page.getByRole('heading', { name: 'Coach', exact: true })).toBeVisible();

    for (const name of ['Edit goal', 'Edit macros', 'Edit body']) await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Edit plan', exact: true }).click();

    await expect(page.locator('.coach-step-progress button')).toHaveCount(0);
    const jumps = page.getByRole('navigation', { name: 'Jump to plan step' }).getByRole('button');
    await expect(jumps.first()).toBeVisible();
    // A maintenance plan saved without a weight stops at the goal step until that weight is confirmed.
    await page.getByRole('navigation', { name: 'Jump to plan step' }).getByRole('button', { name: 'Review', exact: true }).click();
    await expect(page.getByRole('spinbutton', { name: /What weight do you want to maintain/ })).toBeVisible();
    await page.getByRole('navigation', { name: 'Jump to plan step' }).getByRole('button', { name: 'Review', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Save profile', exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Dashboard', exact: true }).last().click();
    await page.getByRole('button', { name: /^Body measurements and photos/ }).click();
    await page.getByRole('button', { name: 'Add body record', exact: true }).click();
    let dialog = page.getByRole('dialog', { name: 'Add body record' });
    await dialog.getByLabel('Waist (cm)').fill('82');
    await dialog.getByLabel('Chest (cm)').fill('98');
    await dialog.getByRole('button', { name: 'Save body record', exact: true }).click();
    await expect(dialog).toBeHidden();

    // Opening another record leaves inputs empty until Copy previous measurements is clicked.
    await page.getByRole('button', { name: 'Add body record', exact: true }).click();
    dialog = page.getByRole('dialog', { name: 'Add body record' });
    await expect(dialog.getByLabel('Waist (cm)')).toHaveValue('');
    await expect(dialog).toContainText('Previous: 82 cm');
    await dialog.getByRole('button', { name: 'Copy previous measurements', exact: true }).click();
    await expect(dialog.getByLabel('Waist (cm)')).toHaveValue('82');
    await expect(dialog.getByLabel('Chest (cm)')).toHaveValue('98');
    await dialog.getByRole('button', { name: 'Close' }).click();
  });

  test('settings data export downloads JSON and CSV ZIP bundles', async ({ page, request, context }) => {
    const session = await seedMobileUser(request, 'qol-export', []);
    await context.addCookies(session.cookies);

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible({ timeout: 30000 });
    await openSettingsSection(page, 'This device');

    const [jsonDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download JSON', exact: true }).click(),
    ]);
    expect(jsonDownload.suggestedFilename()).toBe('nutrition-export.json');
    await expect(page.getByText('Downloaded JSON export.')).toBeVisible();

    const [zipDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download CSV ZIP', exact: true }).click(),
    ]);
    expect(zipDownload.suggestedFilename()).toBe('nutrition-export-csv.zip');
    await expect(page.getByText('Downloaded CSV ZIP export.')).toBeVisible();
  });

  test('ask ai proposals prefill quick add, meal description, and weight draft dialogs', async ({ page, request, context }) => {
    const session = await seedMobileUser(request, 'qol-ai-drafts', []);
    await context.addCookies(session.cookies);
    const currentDate = todayInTestZone();
    let batchCounter = 1;
    let currentAction: { type: string; payload: Record<string, unknown> } = {
      type: 'openQuickAddDraft',
      payload: { date: currentDate, time: '14:30', label: 'Protein latte', calories: 180, protein: 20, carbs: 10, fat: 6 },
    };

    await page.route('**/api/ai/conversation*', route =>
      route.fulfill({
        json: {
          conversationId: 'conv-qol',
          conversationVersion: batchCounter,
          messages: [],
          state: null,
          pendingActionBatches: [{ batchId: `batch-${batchCounter}`, status: 'PendingReview', actions: [currentAction] }],
        },
      }));
    await page.route('**/api/ai/action-batches/*/resolve', route => route.fulfill({ status: 204 }));

    // Ask AI is still closing while the dialog it opens is already there: wait until one is left.
    const openProposal = async () => {
      await page.getByRole('button', { name: 'Open', exact: true }).click();
      await expect(page.getByRole('dialog', { name: 'Ask AI', exact: true })).toBeHidden();
    };

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible({ timeout: 30000 });
    await page.getByRole('button', { name: 'Ask AI', exact: true }).last().click();

    await expect(page.getByText('Review quick add')).toBeVisible();
    await openProposal();
    let dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel(/Calories/)).toHaveValue('180');
    await expect(dialog.getByLabel('Name',{exact:true})).toHaveValue('Protein latte');
    await expect(dialog.getByLabel('Protein (g)')).toHaveValue('20');
    await dialog.getByRole('button', { name: 'Close' }).click();
    // An Ask AI draft is unsaved work: closing asks before it is dropped.
    await expect(page.getByText('Discard changes?', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Discard changes' }).click();
    await expect(dialog).toBeHidden();

    batchCounter = 2;
    currentAction = {
      type: 'openAiFoodDescription',
      payload: { date: currentDate, description: 'Two poached eggs on sourdough' },
    };
    await page.getByRole('button', { name: 'Ask AI', exact: true }).last().click();
    await expect(page.getByText('Review meal description')).toBeVisible();
    await openProposal();
    dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Meal description and portions')).toHaveValue('Two poached eggs on sourdough');
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toBeHidden();

    batchCounter = 3;
    currentAction = { type: 'openWeightEntry', payload: { date: currentDate, kg: 79.4 } };
    await page.getByRole('button', { name: 'Ask AI', exact: true }).last().click();
    await expect(page.getByText('Review weight entry')).toBeVisible();
    await openProposal();
    dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel(/Weight \(kg\)/)).toHaveValue('79.4');
    // The suggestion differs from today's recorded weigh-in, so it is an unsaved change.
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByText('Discard changes?', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Discard changes' }).click();
    await expect(dialog).toBeHidden();
  });

  test('pwa share target handles invalid alerts and pending shared photo attachment', async ({ page, request, context }) => {
    const session = await seedMobileUser(request, 'qol-pwa-share', []);
    await context.addCookies(session.cookies);

    await page.goto('/?pwaShare=too-large');
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible({ timeout: 30000 });
    await expect(page.getByText(/larger than the 20 MB limit/)).toBeVisible();
    await page.getByRole('button', { name: 'Dismiss', exact: true }).click();
    await expect(page).not.toHaveURL(/pwaShare/);

    await page.evaluate(async base64 => {
      const binary = Uint8Array.from(atob(base64), ch => ch.charCodeAt(0)).buffer;
      const req = indexedDB.open('nutrition-local');
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('pwa_incoming', 'readwrite');
        tx.objectStore('pwa_incoming').put(
          { id: 'pwa-share-1', mime: 'image/png', size: binary.byteLength, createdAt: Date.now(), name: 'meal.png', bytes: binary },
          'pending',
        );
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    }, SAMPLE_PNG_BASE64);

    await page.goto('/?pwaShare=1');
    const shareDialog = page.getByRole('dialog', { name: 'Attach shared photo' });
    await expect(shareDialog).toBeVisible({ timeout: 30000 });
    await shareDialog.getByRole('button', { name: 'Attach photo', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Scan food or label' })).toBeVisible({ timeout: 30000 });
  });

  test('pwa share target stores an own-origin share but turns away another site\'s form', async ({ page, request, context, baseURL }) => {
    const own = new URL(baseURL ?? 'http://127.0.0.1:5088');
    const otherHost = own.hostname === '127.0.0.1' ? 'localhost' : own.hostname === 'localhost' ? '127.0.0.1' : null;
    test.skip(!otherHost, 'needs a second site name for the same test server');
    const session = await seedMobileUser(request, 'qol-pwa-share-origin', []);
    await context.addCookies(session.cookies);

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible({ timeout: 30000 });
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.reload();
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);

    const postShare = (action: string) => page.evaluate(({ action: target, base64 }) => {
      const form = document.createElement('form');
      form.method = 'post';
      form.enctype = 'multipart/form-data';
      form.action = target;
      form.rel = 'noreferrer';
      const input = document.createElement('input');
      input.type = 'file';
      input.name = 'image';
      const transfer = new DataTransfer();
      transfer.items.add(new File([Uint8Array.from(atob(base64), ch => ch.charCodeAt(0))], 'meal.png', { type: 'image/png' }));
      input.files = transfer.files;
      form.append(input);
      document.body.append(form);
      form.submit();
    }, { action, base64: SAMPLE_PNG_BASE64 });
    const pendingShare = () => page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('nutrition-local');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      try {
        if (!db.objectStoreNames.contains('pwa_incoming')) return false;
        const tx = db.transaction('pwa_incoming', 'readonly');
        const value = await new Promise<unknown>((resolve, reject) => {
          const get = tx.objectStore('pwa_incoming').get('pending');
          get.onsuccess = () => resolve(get.result);
          get.onerror = () => reject(get.error);
        });
        return value !== undefined;
      } finally { db.close(); }
    });
    const shareUrl = new URL('/share-target', own).href;

    // Another site's form, with its referrer stripped, still names its origin and is turned away.
    const otherSite = new URL(own.href);
    otherSite.hostname = otherHost as string;
    await page.goto(otherSite.href);
    await Promise.all([page.waitForURL(url => url.origin === own.origin), postShare(shareUrl)]);
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible({ timeout: 30000 });
    await expect(page.getByRole('dialog', { name: 'Attach shared photo' })).toHaveCount(0);
    expect(await pendingShare()).toBe(false);

    // The same photo posted by the app's own origin goes through the worker to the prompt.
    await postShare(shareUrl);
    await expect(page.getByRole('dialog', { name: 'Attach shared photo' })).toBeVisible({ timeout: 30000 });
  });

  test('native android bridge receives today widget summary updates', async ({ page, request, context }) => {
    const session = await seedMobileUser(request, 'qol-widget', [
      { name: 'Oats', time: '08:00', calories: 400, protein: 16, carbs: 60, fat: 8 },
    ]);
    await context.addCookies(session.cookies);
    await mockNativeDevice(page);

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible({ timeout: 30000 });
    await expect.poll(async () => page.evaluate(() => (window as unknown as { __nativeDevice?: { calls: string[] } }).__nativeDevice?.calls ?? []))
      .toContain('NutritionDevice.updateWidgetSummary');
  });
});
