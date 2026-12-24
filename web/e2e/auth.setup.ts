import { test as setup } from '@playwright/test';
import { seedMobileUser } from './helpers/seed';

setup('sign in once and save the session', async ({ request }) => {
  const origin = process.env.NUTRITION_TEST_URL ?? 'http://127.0.0.1:5088';
  const reset = await request.post('/api/auth/dev-reset', {
    headers: {
      Origin: origin,
      'X-Nutrition-Request': '1'
    }
  });
  if (!reset.ok()) {
    throw new Error(`Could not reset the isolated end-to-end database: ${await reset.text()}`);
  }
  await seedMobileUser(request, 'test-alice', []);
  await request.storageState({ path: process.env.NUTRITION_TEST_AUTH_PATH ?? 'e2e/.auth/user.json' });
});
