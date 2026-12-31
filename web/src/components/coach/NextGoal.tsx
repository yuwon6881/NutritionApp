import {useEffect,useId,useMemo,useRef} from 'react';
import {Check} from 'lucide-react';
import type {AppState} from '../../types';
import {finishedGoal,type FinishedGoal} from '../../lib/nextGoal';
import {FactLine} from '../ui/FactLine';
import {Sparkline} from '../ui/Sparkline';
import {useMarkFlight} from '../ui/useMarkFlight';
import {GoalChoice,type GoalChoiceProps} from './GoalChoice';
import './next-goal.css';

/** What came of the goal that is over: the change, how long it took, and the trend that got there. */
function Finished({goal}:{goal:FinishedGoal}){
  const id=useId();
  const mark=useRef<HTMLSpanElement>(null);
  useMarkFlight(mark);
  return <section className="finished-goal" aria-labelledby={id}>
    <span ref={mark} className="finished-goal-mark" aria-hidden="true"><Check size={20} strokeWidth={2.75}/></span>
    <div>
      <h4 id={id}>{goal.title}</h4>
      {goal.facts.length>0&&<p><FactLine text={goal.facts.join(' · ')}/></p>}
    </div>
    {goal.change&&<strong><span className="sr-only">Since start </span>{goal.change}</strong>}
    {goal.ends&&<div className="finished-goal-line">
      <Sparkline points={goal.line}/>
      <p><span><span className="sr-only">From </span>{goal.ends[0]}</span><span><span className="sr-only">to </span>{goal.ends[1]}</span></p>
    </div>}
  </section>;
}

/**
 * Where a finished goal hands over to the next: first what came of it, then the three ways on. Nothing is picked. It
 * draws itself in once, on opening, and can be used from the first frame.
 */
export function NextGoal({state,first,onSeen,...choice}:GoalChoiceProps&{
  state:AppState;
  /** Not shown yet since Coach opened. */
  first:boolean;
  onSeen:()=>void;
}){
  const {current}=choice.basis;
  const finished=useMemo(()=>finishedGoal(state,current),[state,current]);
  const playing=useRef(first);
  useEffect(onSeen,[]);
  return <div className="next-goal" data-first={playing.current||undefined}>
    {finished&&<Finished goal={finished}/>}
    <GoalChoice {...choice} label="Choose one"/>
  </div>;
}
