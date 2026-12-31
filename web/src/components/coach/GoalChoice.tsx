import {ArrowDownRight,ArrowRight,ArrowUpRight} from 'lucide-react';
import type {ProfileDraft,UnitPreferences} from '../../types';
import {goalLabel} from '../../lib/goalHistory';
import {goalCalories,goalKeys,type GoalKey} from '../../lib/nextGoal';
import {displayEnergy,energyLabel} from '../../lib/units';
import {FieldFrame} from '../ui/Form';
import {CurrentBadge} from './CurrentBadge';
import './goal-choice.css';

const directions={lose:ArrowDownRight,maintain:ArrowRight,gain:ArrowUpRight} as const;

export interface GoalChoiceProps{
  draft:ProfileDraft;
  basis:Parameters<typeof goalCalories>[1];
  units:UnitPreferences;
  onChoose:(goal:GoalKey)=>void;
}

/** The three goals, each with where it leads and the daily calories it would start at. */
export function GoalChoice({draft,basis,units,onChoose,label,saved}:GoalChoiceProps&{
  label:string;
  /** The goal of the plan being edited. */
  saved?:ProfileDraft['goal'];
}){
  const calories=goalCalories(draft,basis);
  const known=goalKeys.some(goal=>calories[goal]!=null);
  return <FieldFrame label={label} missing="Choose a goal to continue." className="choice-field"><fieldset role="radiogroup" className="coach-goals goal-choice">
    <legend><span>{label}</span>{known&&<span aria-hidden="true">Estimated daily target</span>}</legend>
    <div className="goal-choices">{goalKeys.map(goal=>{
      const Direction=directions[goal];
      const target=calories[goal];
      return <label key={goal} htmlFor={`coach-goal-${goal}`} className={`coach-goal-option goal-option${draft.goal===goal?' selected':''}`}>
        <input id={`coach-goal-${goal}`} required type="radio" name="coach-goal" value={goal} checked={draft.goal===goal} aria-label={`${goalLabel(goal)}${saved===goal?' Current':''}`} aria-describedby={target==null?undefined:`goal-target-${goal}`} onChange={()=>onChoose(goal)}/>
        <Direction size={20} aria-hidden="true"/>
        <span className="goal-option-name">{goalLabel(goal)}{saved===goal&&<CurrentBadge/>}</span>
        {target!=null&&<span id={`goal-target-${goal}`} className="goal-option-target"><span className="sr-only">About </span><strong>{displayEnergy(target,units.energy)}</strong> <small>{energyLabel(units.energy)}</small><span className="sr-only"> a day</span></span>}
      </label>;
    })}</div>
  </fieldset></FieldFrame>;
}
