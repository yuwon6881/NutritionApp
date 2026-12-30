import type {GoalProgress,PhaseDecision,WeightGoalMetric} from '../types';
import {goalLabel} from './goalHistory';

/** The weight a goal is judged by. Waiting for the trend is a choice for this goal, whatever the account uses otherwise. */
export const goalMetric=(setting:WeightGoalMetric|null|undefined,decision:PhaseDecision|undefined):WeightGoalMetric=>
  decision?.decision==='await-trend'?'trend':setting??'scale';

export type GoalStanding='open'|'reached'|'complete';

/** Under way, reached and waiting for the person's decision, or completed. A goal judged by the trend is not reached by the scale. */
export function goalStanding(progress:GoalProgress|null|undefined,metric:WeightGoalMetric):GoalStanding{
  if(!progress)return 'open';
  if(progress.complete)return 'complete';
  if(progress.durationReached||progress.trendReached)return 'reached';
  return progress.scaleReached&&!progress.awaitingTrend&&metric!=='trend'?'reached':'open';
}

/** A goal that is over, in the words every page uses: a weight is reached, a timed phase has finished. Null while it runs. */
export function goalOutcome(progress:GoalProgress|null|undefined,metric:WeightGoalMetric='scale'):string|null{
  if(!progress||goalStanding(progress,metric)==='open')return null;
  return progress.mode==='duration'?`${goalLabel(progress.goal??'maintain')} finished`:'Goal reached';
}
