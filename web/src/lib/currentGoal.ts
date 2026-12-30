import type {AppState,CoachResult,GoalProgress,PhaseDecision,WeightGoalMetric} from '../types';
import {goalMetric,goalStanding,type GoalStanding} from './goalDecision';
import {liveGoalProgress,mergeGoalProgress} from './goalProgress';

export type CurrentGoal={
  progress:GoalProgress|null;
  /** The weight it is judged by. */
  metric:WeightGoalMetric;
  standing:GoalStanding;
  /** What the person chose once it was reached, if they did. */
  decision?:PhaseDecision;
};

/** The goal of the accepted plan as it stands today, read the same way by the Dashboard, Coach and the check-in. */
export function currentGoal(state:AppState,current:string):CurrentGoal{
  const accepted=state.plans.find(plan=>!plan.deleted);
  const plan:CoachResult|undefined=accepted?JSON.parse(accepted.resultJson):undefined;
  const decision=state.phaseDecisions?.find(item=>item.profileRevision===state.profileRevision&&!item.deleted);
  const metric=goalMetric(state.settings?.weightGoalMetric,decision);
  const weights=[...(state.weightTrendSeed??[]),...state.weights.filter(weight=>!weight.deleted)];
  const progress=mergeGoalProgress(plan?.goalProgress,liveGoalProgress(state.profile,weights,current,decision,metric),decision,metric);
  return {progress,metric,standing:goalStanding(progress,metric),decision};
}
