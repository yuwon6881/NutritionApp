import { expect, it } from 'vitest';
import { trainingWarning, withTraining, type TrainingAnswer } from './trainingFreshness';
import type { AppState, LocalData } from '../types';

const current = { id: 'a', workoutConnected: true, workoutWarning: null } as AppState;
const stored = { ...current, workoutWarning: 'Stored failure' };
it('keeps the live success or failure after an independent bootstrap refresh', () => {
  expect(trainingWarning(current, stored, 'a')).toBeNull();
  expect(trainingWarning({ ...current, workoutWarning: 'Live failure' }, stored, 'a')).toBe('Live failure');
});
it('honors disconnection and isolates outcomes between accounts', () => {
  expect(trainingWarning(current, { ...stored, workoutConnected: false }, 'a')).toBe('Stored failure');
  expect(trainingWarning(current, stored, 'b')).toBe('Stored failure');
  expect(trainingWarning(current, { ...stored, id: 'b' }, 'a')).toBe('Stored failure');
  expect(trainingWarning(current, stored, null)).toBe('Stored failure');
});
it('keeps the account as it is when the workouts say nothing new', () => {
  const answer = (over: Partial<TrainingAnswer> = {}) => ({ summaries: [{ id: 'w1', workoutName: 'Pull' }], lastSuccessAt: '2026-12-29T05:00:00Z', workoutConnected: true, workoutWarning: null, ...over }) as TrainingAnswer;
  const first = withTraining({ state: { id: 'a' } as AppState, queue: [] } as LocalData, answer());
  expect(first.state).toMatchObject({ id: 'a', trainingSyncedAt: '2026-12-29T05:00:00Z', workoutConnected: true });
  // Read again from the server: equal, never the same object.
  expect(withTraining(first, answer())).toBe(first);
  expect(withTraining(first, answer({ workoutWarning: 'Try again later.' })).state.workoutWarning).toBe('Try again later.');
  expect(withTraining(first, answer({ lastSuccessAt: '2026-12-29T06:00:00Z' })).state.trainingSyncedAt).toBe('2026-12-29T06:00:00Z');
});
