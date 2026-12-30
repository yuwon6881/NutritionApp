import {ArrowLeftRight} from 'lucide-react';
import type {NutritionStore} from '../../useNutritionStore';
import type {Day,EnergyUnit,Entry,TodayNutritionView} from '../../types';
import type {CheckInSchedule} from '../../lib/checkIn';
import {Button} from '../ui/Button';
import {CheckInButton} from '../CheckInButton';
import {EnergyRing} from '../EnergyRing';
import {useEasedFigures} from '../ui/useEasedFigures';
import {useLingering} from '../ui/useLingering';
import {WorkingLine} from '../ui/WorkingLine';
import {DayFigures} from './DayFigures';
import {GoalReachedOrb} from '../GoalReachedOrb';
import {TodayMacros} from './TodayMacros';
import {useCardView} from './useCardView';

type DayTargets={calories:number|null;protein:number|null;carbs:number|null;fat:number|null};

/**
 * Today: one calorie figure in the ring, the figures behind it beside the ring, and one bar per macro. What is
 * left leads; tapping the ring swaps it with what is logged, and the choice is saved to the account.
 */
export function TodayNutritionCard({store,entries,savedDay,total,targets,energyUnit,intro,updating=false,goalDecision,checkIn,checkInReady,onOpenCheckIn,onOpenGoal}:{
  store:NutritionStore;
  entries:Entry[];
  savedDay:Day|undefined;
  total:number;
  targets:DayTargets;
  energyUnit:EnergyUnit;
  intro:boolean;
  /** The figures are a saved copy the server is still checking. */
  updating?:boolean;
  goalDecision:boolean;
  checkIn:CheckInSchedule|undefined;
  checkInReady:boolean;
  onOpenCheckIn:(trigger:HTMLElement)=>void;
  onOpenGoal:(trigger:HTMLElement)=>void;
}){
  const [view,setView]=useCardView<TodayNutritionView>(store,'todayNutritionView','remaining');
  const drawn=useEasedFigures({total,target:targets.calories});
  const leaving=useLingering(updating);
  const flip=view==='remaining'?'Show what is logged':'Show what is left';
  return <section className="panel today-nutrition-card" aria-label="Today nutrition" data-view={view}>
    {(updating||leaving)&&<span className="today-updating" data-leaving={leaving||undefined}><WorkingLine/></span>}
    {goalDecision
      ?<div className="energy-prompt">
        <GoalReachedOrb onClick={onOpenGoal}/>
        <div className="energy-prompt-copy"><h3>Goal reached</h3><p>Choose what comes next</p></div>
      </div>
      :checkInReady&&checkIn
      ?<div className="energy-prompt">
        <CheckInButton schedule={checkIn} label="Review this week" onClick={onOpenCheckIn}/>
        <div className="energy-prompt-copy"><h3>Weekly check-in</h3><p>Ready to review</p></div>
      </div>
      :<div className="energy-today">
        <h3 className="sr-only">Energy</h3>
        <div className="energy-dial">
          <EnergyRing total={total} target={targets.calories} drawn={drawn} energyUnit={energyUnit} intro={intro} view={view}/>
          {/* The button lies over the ring, so the ring keeps its own spoken figures. Its mark stands in the
              corner the circle leaves free, clear of the figure. */}
          <Button presentation="plain" className="energy-flip" aria-label={flip} title={flip} onClick={()=>setView(view==='remaining'?'current':'remaining')}>
            <ArrowLeftRight size={15} aria-hidden="true"/>
          </Button>
        </div>
        <DayFigures total={total} target={targets.calories} drawn={drawn} energyUnit={energyUnit} view={view}/>
      </div>}
    <TodayMacros entries={entries} savedDay={savedDay} targets={targets} view={view}/>
  </section>;
}
