import {Button} from '../ui/Button';
import {SelectionIndicator} from '../ui/Motion';

interface StepItem<T extends string>{id:T;label:string}

/**
 * Step shortcuts for editing an accepted plan, in the look every tab row shares: one lifted tile glides to the
 * step in view. They fill the row where all eight fit and slide sideways where they do not, with the current
 * step kept in view. Kept outside `.coach-step-progress`, which only reports progress.
 */
export function CoachStepJumps<T extends string>({steps,current,onJump}:{
  steps:readonly StepItem<T>[];
  current:T;
  onJump:(id:T)=>void;
}){
  return <SelectionIndicator active={current} className="segmented-control coach-step-jumps" dataLayout="scroll" role="navigation" ariaLabel="Jump to plan step">
    {steps.map((item,index)=>{
      const isCurrent=item.id===current;
      return <Button
        key={item.id}
        data-selection-key={item.id}
        size="md"
        variant="secondary"
        className={`coach-step-jump${isCurrent?' segment-active':''}`}
        aria-current={isCurrent?'step':undefined}
        onClick={()=>{if(!isCurrent)onJump(item.id);}}
      ><span className="coach-step-jump-index" aria-hidden="true">{index+1}</span>{item.label}</Button>;
    })}
  </SelectionIndicator>;
}
