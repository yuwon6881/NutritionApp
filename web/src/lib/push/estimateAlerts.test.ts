import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { estimateAlertHeaders, estimateAlertsEnabled, setEstimateAlertsEnabled } from './estimateAlerts';

beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  });
});
afterEach(() => vi.unstubAllGlobals());

it('names this device with a scan until its owner turns the alert off, per account', () => {
  const header = estimateAlertHeaders('a');
  expect(header['X-Nutrition-Notify-Device']).toBeTruthy();
  expect(estimateAlertHeaders('a')).toEqual(header);
  setEstimateAlertsEnabled('a', false);
  expect(estimateAlertHeaders('a')).toEqual({});
  expect(estimateAlertsEnabled('b')).toBe(true);
  setEstimateAlertsEnabled('a', true);
  expect(estimateAlertHeaders('a')).toEqual(header);
});
