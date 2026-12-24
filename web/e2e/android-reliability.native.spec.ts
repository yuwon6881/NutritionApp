import {debugScreenshot} from './helpers/screenshots';
import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { signInApi } from './signIn';
import { ensureAcceptedPlan } from './helpers/acceptedPlan';
import { mockNativeDevice } from './helpers/nativeDevice';
import {openSettingsSection} from './helpers/settings';

test.beforeEach(async ({ page }) => {
  await signInApi(page.request);
  const state = await (await page.request.get('/api/state')).json();
  if (!state.profile) {
    const response = await page.request.post('/api/sync', { headers: {
      Origin: process.env.NUTRITION_TEST_URL ?? 'http://127.0.0.1:5088', 'X-Nutrition-Request': '1'
    }, data: { id: randomUUID(), kind: 'profile', recordId: state.id, expectedRevision: 0, delete: false, data: {
      dateOfBirth: '1996-03-14', heightCm: 170, weightKg: 81, sex: 'female', activity: 1.4, goal: 'maintain', maintenance: 2500,
      timeZone: 'Asia/Kuala_Lumpur', phaseMode: 'open', energyAdjustmentPercent: 0
    } } });
    expect(response.ok(), await response.text()).toBeTruthy();
  }
  await ensureAcceptedPlan(page.request);
  await page.route('**/api/notifications/status*', route => route.fulfill({ json: { configured: true, thisDeviceSubscribed: false } }));
  await page.route('**/api/notifications/check-in-reminder', route => route.fulfill({ json: {
    enabled: false, weekday: 1, localTime: '08:00', timeZoneId: 'Asia/Kuala_Lumpur'
  } }));
  await mockNativeDevice(page);
});

for (const width of [390, 768, 1440]) for (const theme of ['light', 'dark']) {
  test(`native Settings recovery actions at ${width}px ${theme}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.addInitScript(value => localStorage.setItem('nutrition-theme', value), theme);
    await page.goto('/');
    await openSettingsSection(page, 'Notifications');
    await expect(page.getByText('Blocked', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'Android settings', exact: true }).click();
    await page.evaluate(() => {
      const native = (window as unknown as { __nativeDevice: { reminder: { channelDisabled: boolean; soundConfigured: boolean }; listeners: Record<string, (data: unknown) => void> } }).__nativeDevice;
      native.reminder.channelDisabled = false;
      native.reminder.soundConfigured = false;
      native.listeners['App:appStateChange']?.({ isActive: true });
      window.dispatchEvent(new Event('focus'));
    });
    await expect(page.getByText('Available but silent', { exact: true })).toBeVisible();
    await page.screenshot({ path: info.outputPath('native-notifications.png'), fullPage: true });
    // The installed APK is named in the version row; diagnostics and update checks are gone.
    await openSettingsSection(page, 'This device');
    await expect(page.getByRole('definition').filter({ hasText: '1.0.1 build 1234' })).toBeVisible();
    await expect(page.getByText('Android diagnostics', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Check for updates', exact: true })).toHaveCount(0);
    await debugScreenshot(page,{ path: info.outputPath('native-settings.png'), fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  });
}

test('shared image attaches as a captured draft and analysis remains explicit', async ({ page }) => {
  let requests = 0;
  await page.route('**/api/scans', route => { requests++; return route.fulfill({ status: 503, json: { error: 'Fixture analysis is unavailable.' } }); });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Food Log', exact: true }).first()).toBeVisible();
  await page.evaluate(() => {
    const native = (window as unknown as { __nativeDevice: { image: unknown; listeners: Record<string, (data: unknown) => void> } }).__nativeDevice;
    native.image = { id: 'a5ade844-b091-4444-b61f-101000000001', mime: 'image/png', size: 68, createdAt: Date.now() };
    native.listeners['NutritionDevice:incomingPhotoReady']?.({});
  });
  await expect(page.getByRole('dialog', { name: 'Attach shared photo' })).toBeVisible();
  await page.getByRole('button', { name: 'Attach photo', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Attach shared photo' })).not.toBeVisible();
  await expect(page.getByRole('button', { name: 'Analyze meal', exact: true })).toBeVisible();
  expect(requests).toBe(0);
  await page.getByRole('button', { name: 'Analyze meal', exact: true }).click();
  await expect.poll(() => requests).toBeGreaterThan(0);
});

test('native Settings export saves through the Android document picker and stays quiet when cancelled', async ({ page }) => {
  await page.goto('/');
  await openSettingsSection(page, 'This device');
  await expect(page.getByRole('button', { name: 'Download JSON', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Download JSON', exact: true }).click();
  await expect(page.getByText('Downloaded JSON export.')).toBeVisible();
  const calls = await page.evaluate(() => (window as unknown as { __nativeDevice: { calls: string[]; exportOutcome: 'saved' | 'cancelled' } }).__nativeDevice.calls);
  expect(calls).toContain('NutritionDevice.saveExportFile');

  await page.evaluate(() => {
    (window as unknown as { __nativeDevice: { exportOutcome: 'saved' | 'cancelled' } }).__nativeDevice.exportOutcome = 'cancelled';
  });
  await page.getByRole('button', { name: 'Download CSV ZIP', exact: true }).click();
  await expect(page.getByText('Downloaded CSV ZIP export.')).toHaveCount(0);
  await expect(page.getByText('Shared CSV ZIP export.')).toHaveCount(0);
  await expect(page.getByText('Export unavailable')).toHaveCount(0);
});
