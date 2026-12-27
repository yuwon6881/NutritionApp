import type {TrainingSummary} from '../types';
import {workoutDone} from '../lib/workouts';

/** The program week as one bar per day: done, under way, still to do. */
export function WorkoutSegments({items}:{items:readonly TrainingSummary[]}){
  return <span className="workout-segments" aria-hidden="true">{items.map((item,index)=><i key={item.id||index} data-state={workoutDone(item)?'done':item.status==='in_progress'?'active':undefined}/>)}</span>;
}
