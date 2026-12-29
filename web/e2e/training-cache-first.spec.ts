import {debugScreenshot} from './helpers/screenshots';
import { expect, test } from '@playwright/test';
import { performanceFixture, performanceSummary } from '../performance/fixtures';

test('dated cached workouts remain usable while the live peer refresh waits', async ({ page }, info) => {
  const fixture = performanceFixture(7);
  fixture.state.workoutConnected = true;
  const date = fixture.state.end;
  const summary = { id: 'cached-workout', status: 'completed', localDate: date, startedAt: `${date}T08:00:00Z`,
    finishedAt: `${date}T09:00:00Z`, workoutName: 'Cached training', muscleGroups: ['Chest'],
    workingSetCount: 18, externalVolumeKg: 7021, systemVolumeKg: 1158, averageRpe: 8.2 };
  let release!: () => void;
  const live = new Promise<void>(resolve => { release = resolve; });
  const requests: boolean[] = [];
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/auth/me') return route.fulfill({ json: { id: fixture.state.id, displayName: 'Performance' } });
    if (url.pathname === '/api/bootstrap') return route.fulfill({ json: fixture.state });
    if (url.pathname === '/api/progress/summary') return route.fulfill({ json: performanceSummary(fixture.state), headers: { ETag: '"summary"' } });
    if (url.pathname === '/api/body-records') return route.fulfill({ json: { records: [], hasMore: false, nextCursor: null } });
    if (url.pathname === '/api/photos') return route.fulfill({ json: { sets: [], hasMore: false, nextCursor: null } });
    if (url.pathname !== '/api/training/summary') return route.fulfill({ json: { configured: false, connected: false, subscriptions: [], enabled: false } });
    const cached = url.searchParams.get('cacheOnly') === 'true';
    requests.push(cached);
    if (!cached) await live;
    await route.fulfill({ json: { workoutConnected: true, lastSuccessAt: `${date}T09:00:00Z`,
      summaries: [{ ...summary, workoutName: cached ? 'Cached training' : 'Fresh training' },
        { ...summary, id:'up-next', status:'upcoming', workoutName:'Full Body 3: Squat, Dip', startedAt:null, finishedAt:null,
          workingSetCount:0, externalVolumeKg:null, systemVolumeKg:null, averageRpe:null }] } });
  });
  try {
    await page.goto('/activity');
    const card = page.locator('.training-summary');
    await expect(card).toContainText('Cached training');
    await expect(card).toContainText('Last synced');
    await expect(card).toContainText('Refreshing');
    await expect(page.getByRole('button', { name: 'Add entry', exact: true }).last()).toBeEnabled();
    await expect.poll(() => requests).toEqual([true, false]);
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(card).toContainText('Cached training');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const metrics=card.locator('.training-summary-metrics');
      expect(await metrics.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
      await expect(card.getByText('Up next',{exact:true})).toBeVisible();
      await debugScreenshot(card,{ path: info.outputPath(`cached-training-${width}.png`) });
    }
    release();
    await expect(card).toContainText('Fresh training');
    await expect(card).not.toContainText('Refreshing');
    expect(requests).toEqual([true, false]);
    await page.emulateMedia({colorScheme:'dark'});
    await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
    await debugScreenshot(page.locator('.activity-cards'),{path:info.outputPath('activity-workouts-dark.png')});
    // From now on this device has an answer of its own, so the next opening asks only for the live one.
    await page.reload();
    await expect(card).toContainText('Fresh training');
    await expect.poll(() => requests).toEqual([true, false, false]);
    await expect(card).not.toContainText('Refreshing');
    expect(requests).toEqual([true, false, false]);
  } finally { release(); }
});

for (const status of [503, 401, 403]) test(status === 503 ? 'an unavailable cached read still reaches the live training summary'
  : `cached training access rejection stops the live request (${status})`, async ({ page }) => {
  const fixture = performanceFixture(7);
  fixture.state.workoutConnected = true;
  const requests: boolean[] = [];
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/auth/me') return route.fulfill({ json: { id: fixture.state.id, displayName: 'Performance' } });
    if (url.pathname === '/api/bootstrap') return route.fulfill({ json: fixture.state });
    if (url.pathname === '/api/progress/summary') return route.fulfill({ json: performanceSummary(fixture.state), headers: { ETag: '"summary"' } });
    if (url.pathname === '/api/body-records') return route.fulfill({ json: { records: [], hasMore: false, nextCursor: null } });
    if (url.pathname === '/api/photos') return route.fulfill({ json: { sets: [], hasMore: false, nextCursor: null } });
    if (url.pathname !== '/api/training/summary') return route.fulfill({ json: { configured: false, connected: false, enabled: false, subscriptions: [] } });
    const cached = url.searchParams.get('cacheOnly') === 'true';
    requests.push(cached);
    if (cached) return route.fulfill({ status, json: { message: 'Stored summary unavailable' } });
    return route.fulfill({ json: { workoutConnected: true, workoutWarning: null, summaries: [] } });
  });
  await page.goto('/activity');
  // Out of reach is not the same as nothing planned, so a refusal is never read as an empty week.
  await expect(page.locator('.training-summary')).toContainText(status === 503 ? 'No workouts' : 'Workout sync needs attention');
  await expect(page.getByText('No workouts', { exact: true })).toHaveCount(status === 503 ? 1 : 0);
  await expect(page.getByText('Workout sync needs attention', { exact: true })).toHaveCount(status === 503 ? 0 : 1);
  expect(requests).toEqual(status === 503 ? [true, false] : [true]);
});
