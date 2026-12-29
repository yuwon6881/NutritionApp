import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { defineConfig } from 'vitest/config';

// Tests that replace modules need their own module graph. They are found from their source, so a new one cannot be
// forgotten here and leak its mocks into its neighbours.
const replacesModules = /\bvi\.(?:mock|doMock|resetModules)\(/;

// Tests that mock nothing but drive module-level state (caches, listeners, queues) of the code they cover.
const drivesModuleState = [
  'src/lib/appHistory.test.ts',
  'src/lib/availabilityRecovery.test.ts',
  'src/lib/googleHealth.test.ts',
  'src/lib/integrationDispatch.test.ts',
  'src/lib/launchRequests.test.ts',
  'src/lib/localDataRemoval.test.ts',
  'src/lib/localMigration.test.ts',
  'src/lib/localRecovery.test.ts',
  'src/lib/savedBodyPage.test.ts'
];

const root = import.meta.dirname;
const testFiles = readdirSync(join(root, 'src'), { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile() && /\.test\.tsx?$/.test(entry.name))
  .map(entry => relative(root, join(entry.parentPath, entry.name)).replaceAll('\\', '/'));
const isolatedTests = testFiles.filter(file => drivesModuleState.includes(file) || replacesModules.test(readFileSync(join(root, file), 'utf8')));

export default defineConfig({
  test: {
    pool: 'threads',
    maxWorkers: process.env.CI ? 2 : 4,
    projects: [
      {
        test: {
          name: 'pure',
          include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
          exclude: isolatedTests,
          isolate: false
        }
      },
      {
        test: {
          name: 'isolated',
          include: isolatedTests,
          isolate: true
        }
      }
    ]
  }
});
