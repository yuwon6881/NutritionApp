import type { EnergyUnit } from '../types';
import type { BasketLine } from './foodBasket';
import type { DatedFoodBatch } from './foodBatchStore';
import type { StoredFoodScan } from './foodScanQueue';
import type { FoodScanDraft } from './foodScans';
import { displayEnergy, energyLabel } from './units';

export type ScanInboxItem =
  | { kind: 'running'; key: string; count: number }
  | { kind: 'label' | 'failed' | 'waiting'; key: string; scan: Pick<FoodScanDraft, 'id' | 'date' | 'mode'>; message: string }
  | { kind: 'batch'; key: string; date: string; count: number; names: string[]; calories: number };

const upTo = (names: string[], limit: number) => names.length > limit
  ? `${names.slice(0, limit).join(', ')} and ${names.length - limit} more`
  : names.join(', ');

/** Names the foods an estimate added, without listing a whole banquet. */
export function openBatchLabel(names: string[]): string {
  return `${upTo(names, 3)}. Check the portions before logging.`;
}

export function foodNames(names: string[]): string {
  return upTo(names, 3);
}

function totalEnergy(calories: number, unit: EnergyUnit): string {
  return `${displayEnergy(calories, unit)} ${energyLabel(unit)}`;
}

export function deliveredMessage(lines: Pick<BasketLine, 'name' | 'calories'>[], unit: EnergyUnit): string {
  const what = lines.length === 1 ? lines[0].name : `${lines.length} foods`;
  return `${what} added to your batch · ${totalEnergy(lines.reduce((sum, line) => sum + line.calories, 0), unit)}`;
}

export function batchMessage(item: { names: string[]; calories: number }, unit: EnergyUnit): string {
  return `${foodNames(item.names)} · ${totalEnergy(item.calories, unit)}`;
}

/** What the top bar still has to offer the person: things to act on first, running work last. */
export function scanInboxItems(scans: StoredFoodScan[], batches: DatedFoodBatch[]): ScanInboxItem[] {
  const items: ScanInboxItem[] = [];
  for (const { draft } of scans) {
    const scan = { id: draft.id, date: draft.date, mode: draft.mode };
    if (draft.status === 'failed') items.push({ kind: 'failed', key: draft.id, scan, message: draft.error ?? 'AI could not estimate this meal. Try again.' });
    else if (draft.status === 'review' && draft.mode === 'label') items.push({ kind: 'label', key: draft.id, scan, message: 'Enter how much you had to add it to your batch.' });
  }
  for (const { date, lines } of batches) items.push({
    kind: 'batch', key: `batch:${date}`, date, count: lines.length,
    names: lines.map(line => line.name), calories: lines.reduce((sum, line) => sum + line.calories, 0),
  });
  // The slot's own unsent photo is simply an open form; only one set aside for another scan needs a way back.
  for (const { draft, parked } of scans) if (parked && draft.status === 'captured')
    items.push({ kind: 'waiting', key: draft.id, scan: { id: draft.id, date: draft.date, mode: draft.mode }, message: 'It is saved on this device and has not been analyzed.' });
  const running = scans.filter(({ draft }) => draft.status === 'submitted').length;
  if (running) items.push({ kind: 'running', key: 'running', count: running });
  return items;
}

export type ScanAction = Exclude<ScanInboxItem, { kind: 'running' }>;

/** The few words the top bar has room for. */
export function scanActionLabel(item: ScanAction): string {
  if (item.kind === 'batch') return `Review ${item.count} ${item.count === 1 ? 'food' : 'foods'}`;
  if (item.kind === 'label') return 'Review label';
  return `${item.scan.mode === 'description' ? 'Estimate' : 'Scan'} ${item.kind === 'failed' ? 'failed' : 'not sent'}`;
}

/** The same thing with its detail, where several are listed one under the other. */
export function scanActionDetail(item: ScanAction, unit: EnergyUnit): string {
  return item.kind === 'batch' ? batchMessage(item, unit) : item.message;
}
