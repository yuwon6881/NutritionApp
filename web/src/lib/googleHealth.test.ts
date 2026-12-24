import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import * as apiModule from './api';
import {
  calculateKnownDayAverage,
  connectGoogleHealth,
  disconnectGoogleHealth,
  getTodayStepCount,
  initialGoogleHealthState,
  recoverGoogleHealthBundledSync,
  resetGoogleHealthState,
  setGoogleHealthBundledSync,
  setGoogleHealthWeightImport,
  shouldShowDashboardSteps,
  syncGoogleHealth,
  GoogleHealthSyncState,
} from './googleHealth';

describe('calculateKnownDayAverage', () => {
  it('returns null for empty array', () => {
    expect(calculateKnownDayAverage([])).toBeNull();
  });

  it('returns null when all day counts are null', () => {
    const days = [
      { date: '2026-09-01', count: null },
      { date: '2026-09-02', count: null },
    ];
    expect(calculateKnownDayAverage(days)).toBeNull();
  });

  it('calculates rounded average ignoring null days', () => {
    const days = [
      { date: '2026-09-01', count: 5000 },
      { date: '2026-09-02', count: null },
      { date: '2026-09-03', count: 6001 },
    ];
    // (5000 + 6001) / 2 = 5500.5 -> 5501
    expect(calculateKnownDayAverage(days)).toBe(5501);
  });

  it('includes zero step counts in the average calculation', () => {
    const days = [
      { date: '2026-09-01', count: 0 },
      { date: '2026-09-02', count: 10000 },
    ];
    expect(calculateKnownDayAverage(days)).toBe(5000);
  });

  it('excludes specified date (such as today) from the average calculation', () => {
    const days = [
      { date: '2026-09-01', count: 5000 },
      { date: '2026-09-02', count: 1000 },
    ];
    expect(calculateKnownDayAverage(days, '2026-09-02')).toBe(5000);
  });
});

describe('getTodayStepCount', () => {
  it('returns count when today date is found with steps', () => {
    const days = [
      { date: '2026-09-13', count: 8500 },
      { date: '2026-09-14', count: 9200 },
    ];
    expect(getTodayStepCount(days, '2026-09-14')).toBe(9200);
  });

  it('returns null when today date is found with null count', () => {
    const days = [
      { date: '2026-09-14', count: null },
    ];
    expect(getTodayStepCount(days, '2026-09-14')).toBeNull();
  });

  it('returns null when today date is not in days list', () => {
    const days = [
      { date: '2026-09-13', count: 8500 },
    ];
    expect(getTodayStepCount(days, '2026-09-14')).toBeNull();
  });
});

describe('googleHealth sync manager', () => {
  let apiSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    resetGoogleHealthState();
    apiSpy = vi.spyOn(apiModule, 'api');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    resetGoogleHealthState();
  });

  it('returns steps while an independent upload request is still blocked', async () => {
    vi.useFakeTimers();
    const saved = {...initialGoogleHealthState, status: 'connected' as const, freshness: 'fresh' as const,
      days: [{date: '2026-10-01', count: 4321}],
      weightSync: {...initialGoogleHealthState.weightSync, enabled: true, pendingCount: 1}};
    let finishUploads!: (state: GoogleHealthSyncState) => void;
    apiSpy.mockResolvedValueOnce(saved).mockReturnValueOnce(new Promise(resolve => { finishUploads = resolve; }));
    expect((await syncGoogleHealth()).days[0].count).toBe(4321);
    await vi.advanceTimersByTimeAsync(250);
    expect(apiSpy).toHaveBeenNthCalledWith(2, '/integrations/google-health/sync-data', {force: false});
    expect((await syncGoogleHealth()).days[0].count).toBe(4321);
    finishUploads(saved);
    await vi.advanceTimersByTimeAsync(1);
  });

  describe('follow-up upload passes', () => {
    const waiting = (pendingCount: number, state: GoogleHealthSyncState['nutritionSync']['state'] = 'pending'): GoogleHealthSyncState => ({
      ...initialGoogleHealthState, status: 'connected', freshness: 'fresh',
      nutritionSync: {...initialGoogleHealthState.nutritionSync, enabled: true, state: pendingCount ? state : 'idle', pendingCount},
    });
    const passes = () => apiSpy.mock.calls.filter(([path]: unknown[]) => path === '/integrations/google-health/sync-data').length;

    it('finishes a batch larger than one pass without another visit', async () => {
      vi.useFakeTimers();
      apiSpy.mockResolvedValueOnce(waiting(9)).mockResolvedValueOnce(waiting(5)).mockResolvedValueOnce(waiting(1)).mockResolvedValue(waiting(0));
      await syncGoogleHealth();
      await vi.advanceTimersByTimeAsync(5_000);
      expect(passes()).toBe(3);
      await vi.advanceTimersByTimeAsync(3_600_000);
      expect(passes()).toBe(3);
    });

    it('checks a waiting upload a few more times, then leaves it to the next visit', async () => {
      vi.useFakeTimers();
      apiSpy.mockResolvedValue(waiting(1));
      await syncGoogleHealth();
      await vi.advanceTimersByTimeAsync(300);
      expect(passes()).toBe(1);
      await vi.advanceTimersByTimeAsync(21_000);
      expect(passes()).toBe(2);
      await vi.advanceTimersByTimeAsync(151_000);
      expect(passes()).toBe(3);
      await vi.advanceTimersByTimeAsync(601_000);
      expect(passes()).toBe(4);
      await vi.advanceTimersByTimeAsync(3_600_000);
      expect(passes()).toBe(4);
    });

    it('stops when Google Health needs a reconnect or the account changes', async () => {
      vi.useFakeTimers();
      apiSpy.mockResolvedValueOnce(waiting(3)).mockResolvedValue(waiting(3, 'reconnect_required'));
      await syncGoogleHealth();
      await vi.advanceTimersByTimeAsync(3_600_000);
      expect(passes()).toBe(1);

      resetGoogleHealthState();
      apiSpy.mockReset();
      apiSpy.mockResolvedValue(waiting(3));
      await syncGoogleHealth();
      await vi.advanceTimersByTimeAsync(300);
      resetGoogleHealthState();
      await vi.advanceTimersByTimeAsync(3_600_000);
      expect(passes()).toBe(1);
    });
  });

  it('runs an explicit provider refresh after a cached read already in flight', async () => {
    let finish!: (state: GoogleHealthSyncState) => void;
    apiSpy.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    apiSpy.mockResolvedValueOnce(initialGoogleHealthState);
    const cached = syncGoogleHealth();
    const forced = syncGoogleHealth(true);
    finish(initialGoogleHealthState);
    await Promise.all([cached, forced]);
    expect(apiSpy).toHaveBeenNthCalledWith(2, '/integrations/google-health/sync', {force: true, cacheOnly: false});
  });

  it('ignores a late read after the account cache is reset', async () => {
    let finish!: (state: GoogleHealthSyncState) => void;
    apiSpy.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const pending = syncGoogleHealth();
    const rejected = expect(pending).rejects.toMatchObject({name: 'AbortError'});
    resetGoogleHealthState();
    finish({...initialGoogleHealthState, status: 'connected', freshness: 'fresh'});
    await rejected;
    apiSpy.mockResolvedValueOnce(initialGoogleHealthState);
    expect((await syncGoogleHealth()).status).toBe('disconnected');
  });

  it('connectGoogleHealth calls connect endpoint with bundled write sync by default', async () => {
    apiSpy.mockResolvedValueOnce({ authUrl: 'https://accounts.google.com/o/oauth2/v2/auth?test=1' });
    const result = await connectGoogleHealth();
    expect(apiSpy).toHaveBeenCalledWith('/integrations/google-health/connect', {
      syncWeight: true,
      syncNutrition: true,
      syncBodyFat: true,
    });
    expect(result.authUrl).toContain('accounts.google.com');
  });

  it('connectGoogleHealth calls connect endpoint with empty payload when disabled', async () => {
    apiSpy.mockResolvedValueOnce({ authUrl: 'https://accounts.google.com/o/oauth2/v2/auth?test=1' });
    await connectGoogleHealth(false);
    expect(apiSpy).toHaveBeenCalledWith('/integrations/google-health/connect', {});
  });

  it('setGoogleHealthBundledSync updates all three sync preferences', async () => {
    const updatedItem = {
      enabled: true,
      permissionGranted: true,
      state: 'idle' as const,
      pendingCount: 0,
      lastSuccessfulSyncAt: null,
      revision: 1,
    };
    apiSpy.mockResolvedValue(updatedItem);
    await setGoogleHealthBundledSync(true);
    expect(apiSpy).toHaveBeenCalledWith('/integrations/google-health/weight-sync/preference', {enabled: true, revision: 0});
    expect(apiSpy).toHaveBeenCalledWith('/integrations/google-health/nutrition-sync/preference', {enabled: true, revision: 0});
    expect(apiSpy).toHaveBeenCalledWith('/integrations/google-health/body-fat-sync/preference', {enabled: true, revision: 0});
  });

  it('connect requests weigh-in import only when chosen', async () => {
    apiSpy.mockResolvedValue({authUrl: 'https://accounts.google.com/x'});
    await connectGoogleHealth({syncWeight: true, importWeight: true});
    expect(apiSpy).toHaveBeenLastCalledWith('/integrations/google-health/connect', {syncWeight: true, importWeight: true});
    await connectGoogleHealth({syncWeight: true});
    expect(apiSpy).toHaveBeenLastCalledWith('/integrations/google-health/connect', {syncWeight: true});
  });

  it('setGoogleHealthWeightImport sends the revision and stores the returned status', async () => {
    const status = {...initialGoogleHealthState.weightImport, enabled: false, permissionGranted: true, revision: 4};
    apiSpy.mockResolvedValueOnce(status);
    const result = await setGoogleHealthWeightImport(false, 3);
    expect(apiSpy).toHaveBeenCalledWith('/integrations/google-health/weight-import/preference', {enabled: false, revision: 3});
    expect(result).toEqual(status);
  });

  it('defaults the weigh-in import status when an older server omits it', async () => {
    const {weightImport: _omitted, ...legacy} = {
      ...initialGoogleHealthState,
      status: 'connected' as const,
      connectedAt: '2026-09-14T08:00:00Z',
      lastSyncedAt: '2026-09-14T08:00:00Z',
      freshness: 'fresh' as const,
    };
    apiSpy.mockResolvedValueOnce(legacy);
    const state = await syncGoogleHealth(true);
    expect(state.weightImport).toEqual(initialGoogleHealthState.weightImport);
  });

  it('recoverGoogleHealthBundledSync recovers failed or unknown streams', async () => {
    const mockSync: GoogleHealthSyncState = {
      status: 'connected',
      connectedAt: '2026-09-14T08:00:00Z',
      lastSyncedAt: '2026-09-14T08:00:00Z',
      freshness: 'fresh',
      days: [],
      weightSync: {...initialGoogleHealthState.weightSync, state: 'failed'},
      nutritionSync: {...initialGoogleHealthState.nutritionSync, state: 'unknown'},
      bodyFatSync: {...initialGoogleHealthState.bodyFatSync, state: 'idle'},
      weightImport: initialGoogleHealthState.weightImport,
    };
    apiSpy.mockResolvedValueOnce(mockSync);
    await syncGoogleHealth();

    apiSpy.mockResolvedValue(initialGoogleHealthState.weightSync);
    await recoverGoogleHealthBundledSync();
    expect(apiSpy).toHaveBeenCalledWith('/integrations/google-health/weight-sync/recover', {weightId: null});
    expect(apiSpy).toHaveBeenCalledWith('/integrations/google-health/nutrition-sync/recover', {entryId: null});
    expect(apiSpy).not.toHaveBeenCalledWith('/integrations/google-health/body-fat-sync/recover', expect.anything());
  });

  it('syncGoogleHealth calls sync endpoint and updates memory state', async () => {
    const mockSync: GoogleHealthSyncState = {
      status: 'connected',
      connectedAt: '2026-09-14T08:00:00Z',
      lastSyncedAt: '2026-09-14T08:00:00Z',
      freshness: 'fresh',
      days: [
        { date: '2026-09-14', count: 7500 },
      ],
      weightSync: initialGoogleHealthState.weightSync,
      nutritionSync: initialGoogleHealthState.nutritionSync,
      bodyFatSync: initialGoogleHealthState.bodyFatSync,
      weightImport: initialGoogleHealthState.weightImport,
    };
    apiSpy.mockResolvedValueOnce(mockSync);

    const state = await syncGoogleHealth();
    expect(apiSpy).toHaveBeenCalledWith('/integrations/google-health/sync', {force: false, cacheOnly: true});
    expect(state.status).toBe('connected');
    expect(state.freshness).toBe('fresh');
    expect(state.days).toHaveLength(1);
    expect(state.days[0].count).toBe(7500);
  });

  it('coalesces concurrent sync requests to a single in-flight call', async () => {
    const mockSync: GoogleHealthSyncState = {
      status: 'connected',
      connectedAt: '2026-09-14T08:00:00Z',
      lastSyncedAt: '2026-09-14T08:00:00Z',
      freshness: 'fresh',
      days: [],
      weightSync: initialGoogleHealthState.weightSync,
      nutritionSync: initialGoogleHealthState.nutritionSync,
      bodyFatSync: initialGoogleHealthState.bodyFatSync,
      weightImport: initialGoogleHealthState.weightImport,
    };
    let resolveApi: (value: GoogleHealthSyncState) => void;
    const slowPromise = new Promise<GoogleHealthSyncState>((res) => {
      resolveApi = res;
    });
    apiSpy.mockReturnValueOnce(slowPromise);

    const call1 = syncGoogleHealth();
    const call2 = syncGoogleHealth();

    resolveApi!(mockSync);
    const [res1, res2] = await Promise.all([call1, call2]);

    expect(apiSpy).toHaveBeenCalledTimes(1);
    expect(res1).toBe(res2);
  });

  it('skips sync within 2 minutes unless forced', async () => {
    const mockSync: GoogleHealthSyncState = {
      status: 'connected',
      connectedAt: '2026-09-14T08:00:00Z',
      lastSyncedAt: '2026-09-14T08:00:00Z',
      freshness: 'fresh',
      days: [{ date: '2026-09-14', count: 5000 }],
      weightSync: initialGoogleHealthState.weightSync,
      nutritionSync: initialGoogleHealthState.nutritionSync,
      bodyFatSync: initialGoogleHealthState.bodyFatSync,
      weightImport: initialGoogleHealthState.weightImport,
    };
    apiSpy.mockResolvedValue(mockSync);

    await syncGoogleHealth();
    expect(apiSpy).toHaveBeenCalledTimes(1);

    // Call again within 2 minutes without force
    const cached = await syncGoogleHealth(false);
    expect(apiSpy).toHaveBeenCalledTimes(1);
    expect(cached.days[0].count).toBe(5000);

    // Call again with force = true
    await syncGoogleHealth(true);
    expect(apiSpy).toHaveBeenCalledTimes(2);
  });

  it('surfaces failure when previously connected and allows an explicit retry', async () => {
    const connectedState: GoogleHealthSyncState = {
      status: 'connected',
      connectedAt: '2026-09-14T08:00:00Z',
      lastSyncedAt: '2026-09-14T08:00:00Z',
      freshness: 'fresh',
      days: [{ date: '2026-09-14', count: 3000 }],
      weightSync: initialGoogleHealthState.weightSync,
      nutritionSync: initialGoogleHealthState.nutritionSync,
      bodyFatSync: initialGoogleHealthState.bodyFatSync,
      weightImport: initialGoogleHealthState.weightImport,
    };
    apiSpy.mockResolvedValueOnce(connectedState);
    await syncGoogleHealth();

    // Now fail subsequent forced sync
    apiSpy.mockRejectedValueOnce(new Error('Network error'));
    await expect(syncGoogleHealth(true)).rejects.toThrow('Network error');
    apiSpy.mockResolvedValueOnce(connectedState);
    const recovered = await syncGoogleHealth(true);
    expect(recovered.freshness).toBe('fresh');
    expect(recovered.days[0].count).toBe(3000);
  });

  it('disconnectGoogleHealth calls disconnect endpoint and resets to disconnected', async () => {
    apiSpy.mockResolvedValueOnce(initialGoogleHealthState);
    const state = await disconnectGoogleHealth();
    expect(apiSpy).toHaveBeenCalledWith('/integrations/google-health/disconnect', {});
    expect(state.status).toBe('disconnected');
    expect(state.freshness).toBe('unavailable');
  });
});

describe('dashboard step visibility', () => {
  it('shows only connected Google Health accounts, while keeping known connections visible during refresh', () => {
    expect(shouldShowDashboardSteps({status: 'disconnected', connectedAt: null}, false)).toBe(false);
    expect(shouldShowDashboardSteps({status: 'connected', connectedAt: null}, true)).toBe(false);
    expect(shouldShowDashboardSteps({status: 'connected', connectedAt: '2026-09-18T00:00:00Z'}, true)).toBe(true);
    expect(shouldShowDashboardSteps({status: 'reconnect_required', connectedAt: '2026-09-18T00:00:00Z'}, false)).toBe(false);
  });
});
