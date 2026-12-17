import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FoodScanDraft } from './foodScans';
import { lineFromQuickAdd } from './foodBasket';
import { listFoodBatches, readFoodBatch, updateFoodBatch } from './foodBatchStore';
import {
  deliverFoodScan, dismissFoodScan, isFoodScanWatched, listFoodScans, openParkedFoodScan, parkFoodScan,
  settleSubmittedFoodScan, wasFoodScanSeen, watchFoodScan,
} from './foodScanQueue';
import { resetDatabaseConnectionForTests, writeFoodScanDraft } from './local';
import { writeLocalSnapshot } from './localSnapshot';
import { memoryDatabase } from './testDatabase';
import type { LocalData } from '../types';


const ACCOUNT = 'account-a';
const DATE = '2026-12-17';
const SLOT = `${ACCOUNT}:${DATE}`;
const resultJson = (...names: string[]) => JSON.stringify({
  foods: names.map(name => ({ name, quantity: 1, unit: 'serving', calories: 300, protein: null, carbs: 40, fat: 8, fiber: null })),
  questions: [], explanation: '',
});
const scan = (id: string, change: Partial<FoodScanDraft> = {}): FoodScanDraft => ({
  version: 1, id, date: DATE, mode: 'photo', description: '', imageBase64: `photo-${id}`, status: 'submitted', capturedAt: 1, ...change,
});
const finished = (id: string, ...names: string[]) => scan(id, { status: 'review', imageBase64: null, resultJson: resultJson(...names) });
const at = (time: string) => () => time;

let memory: ReturnType<typeof memoryDatabase>;
const saveSlot = (draft: FoodScanDraft) => memory.rows('food_scans').set(SLOT, draft);
beforeEach(() => {
  memory = memoryDatabase(['food_scans', 'food_drafts', 'mutations']);
  resetDatabaseConnectionForTests();
  vi.stubGlobal('indexedDB', memory.factory);
});
afterEach(() => {
  vi.unstubAllGlobals();
  resetDatabaseConnectionForTests();
});

describe('several scans for one date', () => {
  it('parks a running scan so another can start, and completes both', async () => {
    saveSlot(scan('first', { mealTime: '19:00' }));
    expect(await parkFoodScan(ACCOUNT, scan('first'))).toBe(true);
    saveSlot(scan('second'));

    expect(await settleSubmittedFoodScan(ACCOUNT, finished('first', 'Rice'))).toBe(true);
    expect(await settleSubmittedFoodScan(ACCOUNT, finished('second', 'Soup'))).toBe(true);

    const saved = await listFoodScans(ACCOUNT);
    expect(saved.map(({ draft, parked }) => [draft.id, draft.status, parked])).toEqual([['second', 'review', false], ['first', 'review', true]]);
    // Completing a scan keeps what its request did not know, such as the diary slot it came from.
    expect(saved[1].draft.mealTime).toBe('19:00');
  });

  it('ignores a late answer for a scan that was already settled or removed', async () => {
    saveSlot(finished('done', 'Rice'));
    expect(await settleSubmittedFoodScan(ACCOUNT, finished('done', 'Other'))).toBe(false);
    expect(await settleSubmittedFoodScan(ACCOUNT, finished('gone', 'Other'))).toBe(false);
    expect((await listFoodScans(ACCOUNT))[0].draft.resultJson).toContain('Rice');
  });

  it('sets an unreviewed label aside when a different scan starts', async () => {
    saveSlot(scan('label', { mode: 'label', status: 'review', resultJson: resultJson('Yoghurt') }));
    expect(await writeFoodScanDraft(ACCOUNT, { draft: scan('next') })).toBe(true);
    expect((await listFoodScans(ACCOUNT)).map(({ draft, parked }) => [draft.id, parked]).sort()).toEqual([['label', true], ['next', false]]);
  });

  it('reopens a parked scan by swapping it with whatever holds the slot', async () => {
    memory.rows('food_scans').set(`${SLOT}:label`, scan('label', { mode: 'label', status: 'review' }));
    saveSlot(scan('typing', { status: 'captured' }));
    expect(await openParkedFoodScan(ACCOUNT, scan('label'))).toBe(true);
    expect((memory.rows('food_scans').get(SLOT) as FoodScanDraft).id).toBe('label');
    expect((memory.rows('food_scans').get(`${SLOT}:typing`) as FoodScanDraft).status).toBe('captured');
    expect(memory.rows('food_scans').has(`${SLOT}:label`)).toBe(false);
  });

  it('dismisses a failed scan but never a running one', async () => {
    saveSlot(scan('failed', { status: 'failed' }));
    memory.rows('food_scans').set(`${SLOT}:running`, scan('running'));
    expect(await dismissFoodScan(ACCOUNT, scan('failed'))).toBe(true);
    expect(await dismissFoodScan(ACCOUNT, scan('running'))).toBe(false);
    expect((await listFoodScans(ACCOUNT)).map(({ draft }) => draft.id)).toEqual(['running']);
  });

  it('keeps accounts apart', async () => {
    memory.rows('food_scans').set(`account-b:${DATE}`, scan('theirs'));
    expect(await listFoodScans(ACCOUNT)).toEqual([]);
    expect(await settleSubmittedFoodScan(ACCOUNT, finished('theirs', 'Rice'))).toBe(false);
  });
});

describe('moving a finished estimate into the batch', () => {
  it('starts a batch at the capture time and retires the scan', async () => {
    saveSlot(finished('meal', 'Rice', 'Egg'));
    const added = await deliverFoodScan(ACCOUNT, scan('meal'), at('08:10'));
    expect(added?.map(line => line.name)).toEqual(['Rice', 'Egg']);
    expect(await readFoodBatch(ACCOUNT, DATE)).toMatchObject({ time: '08:10', lines: [{ name: 'Rice', protein: null }, { name: 'Egg' }] });
    expect(await listFoodScans(ACCOUNT)).toEqual([]);
  });

  it('adds the foods once when two tabs deliver the same scan', async () => {
    saveSlot(finished('meal', 'Rice'));
    const outcomes = await Promise.all([deliverFoodScan(ACCOUNT, scan('meal'), at('08:10')), deliverFoodScan(ACCOUNT, scan('meal'), at('08:10'))]);
    expect(outcomes.filter(Boolean)).toHaveLength(1);
    expect((await readFoodBatch(ACCOUNT, DATE)).lines).toHaveLength(1);
  });

  it('keeps the meal time of a batch already started', async () => {
    await updateFoodBatch(ACCOUNT, DATE, () => ({ lines: [lineFromQuickAdd({ calories: 90 })], time: '13:45' }));
    saveSlot(finished('meal', 'Rice'));
    await deliverFoodScan(ACCOUNT, scan('meal'), at('08:10'));
    expect(await readFoodBatch(ACCOUNT, DATE)).toMatchObject({ time: '13:45', lines: [{ name: 'Quick add' }, { name: 'Rice' }] });
  });

  it('leaves labels, running scans and unreadable results where they are', async () => {
    saveSlot(scan('label', { mode: 'label', status: 'review', resultJson: resultJson('Yoghurt') }));
    expect(await deliverFoodScan(ACCOUNT, scan('label'), at('08:10'))).toBeNull();
    saveSlot(scan('running'));
    expect(await deliverFoodScan(ACCOUNT, scan('running'), at('08:10'))).toBeNull();
    saveSlot(scan('broken', { status: 'review', resultJson: '{' }));
    await expect(deliverFoodScan(ACCOUNT, scan('broken'), at('08:10'))).rejects.toThrow('invalid estimate');
    expect(await listFoodBatches(ACCOUNT)).toEqual([]);
    expect((await listFoodScans(ACCOUNT))[0].draft.id).toBe('broken');
  });

  it('survives a dialog edit made from an older copy of the batch', async () => {
    const coffee = lineFromQuickAdd({ calories: 5, name: 'Coffee' });
    await updateFoodBatch(ACCOUNT, DATE, () => ({ lines: [coffee] }));
    saveSlot(finished('meal', 'Rice'));
    await Promise.all([
      deliverFoodScan(ACCOUNT, scan('meal'), at('08:10')),
      updateFoodBatch(ACCOUNT, DATE, saved => ({ ...saved, lines: saved.lines.filter(line => line.key !== coffee.key) })),
    ]);
    expect((await readFoodBatch(ACCOUNT, DATE)).lines.map(line => line.name)).toEqual(['Rice']);
  });

  it('keeps foods that arrived while the rest of the batch was being logged', async () => {
    const coffee = lineFromQuickAdd({ calories: 5, name: 'Coffee' });
    await updateFoodBatch(ACCOUNT, DATE, () => ({ lines: [coffee] }));
    saveSlot(finished('meal', 'Rice'));
    await deliverFoodScan(ACCOUNT, scan('meal'), at('08:10'));
    const before = { state: {}, queue: [] } as unknown as LocalData;
    await writeLocalSnapshot(memory.db, ACCOUNT, { ...before, queue: [] }, before, { date: DATE, keys: [coffee.key] });
    expect((await readFoodBatch(ACCOUNT, DATE)).lines.map(line => line.name)).toEqual(['Rice']);
  });
});

it('tells the inbox when the dialog lets a scan go, and whether its outcome was seen', () => {
  const release = watchFoodScan('watched');
  expect(isFoodScanWatched('watched')).toBe(true);
  release(true);
  expect(isFoodScanWatched('watched')).toBe(false);
  expect(wasFoodScanSeen('watched')).toBe(true);
  watchFoodScan('watched')(false);
  expect(wasFoodScanSeen('watched')).toBe(false);
});
