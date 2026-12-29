import type { AppState, LocalData, TrainingSummary } from '../types';
import { sameAnswer } from './sameAnswer';

/** Bootstrap stores the previous peer outcome; a live answer owns its warning. */
export function trainingWarning(current: AppState, incoming: AppState, liveAccount: string | null): string | null | undefined {
  if (liveAccount === current.id && incoming.id === current.id && incoming.workoutConnected !== false)
    return current.workoutWarning;
  return incoming.workoutWarning;
}

export type TrainingAnswer = { summaries: TrainingSummary[]; workoutConnected?: boolean; workoutWarning?: string | null; lastSuccessAt?: string | null };

/** The account with this answer in it, or the same object when the answer says nothing new. */
export function withTraining(data: LocalData, answer: TrainingAnswer): LocalData {
  const { trainingSummaries, trainingSyncedAt, workoutConnected, workoutWarning } = data.state;
  if (sameAnswer([trainingSummaries, trainingSyncedAt, workoutConnected, workoutWarning],
    [answer.summaries, answer.lastSuccessAt, answer.workoutConnected, answer.workoutWarning])) return data;
  return { ...data, state: { ...data.state, trainingSummaries: answer.summaries, trainingSyncedAt: answer.lastSuccessAt,
    workoutConnected: answer.workoutConnected, workoutWarning: answer.workoutWarning } };
}
