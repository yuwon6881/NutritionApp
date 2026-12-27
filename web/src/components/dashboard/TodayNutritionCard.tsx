import {ArrowLeftRight} from 'lucide-react';
import type {NutritionStore} from '../../useNutritionStore';
import type {Day,EnergyUnit,Entry,TodayNutritionView} from '../../types';
import type {CheckInSchedule} from '../../lib/checkIn';
import {displayEnergy,energyLabel} from '../../lib/units';
import {Button} from '../ui/Button';
import {CheckInButton} from '../CheckInButton';
import {EnergyRing} from '../EnergyRing';
import {GoalReachedOrb} from '../GoalReachedOrb';
import {TodayMacros} from './TodayMacros';
import {useCardView} from './useCardView';

type DayTargets={calories:number|null;protein:number|null;carbs:number|null;fat:number|null};

/**
 * Today: calories in the ring and one bar per macro. What is left leads, with what is logged small beside
 * it; tapping the ring swaps the two, and the choice is saved to the account.
 */
export function TodayNutritionCard({store,entries,savedDay,total,targets,energyUnit,intro,goalDecision,checkIn,checkInReady,onOpenCheckIn,onOpenGoal}:{
  store:NutritionStore;
  entries:Entry[];
  savedDay:Day|undefined;
  total:number;
  targets:DayTargets;
  energyUnit:EnergyUnit;
  intro:boolean;
  goalDecision:boolean;
  checkIn:CheckInSchedule|undefined;
  checkInReady:boolean;
  onOpenCheckIn:(trigger:HTMLElement)=>void;
  onOpenGoal:(trigger:HTMLElement)=>void;
}){
  const [view,setView]=useCardView<TodayNutritionView>(store,'todayNutritionView','remaining');
  const flip=view==='remaining'?'Show what is logged':'Show what is left';
  const {calories}=targets;
  const unit=energyLabel(energyUnit);
  const other=calories==null||calories<=0?null:view==='remaining'
    ?`${displayEnergy(total,energyUnit)} of ${displayEnergy(calories,energyUnit)} ${unit}`
    :`${displayEnergy(Math.abs(calories-total),energyUnit)} ${unit} ${total>calories?'over':'left'}`;
  return <section className="panel today-nutrition-card" aria-label="Today nutrition" data-view={view}>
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
          <EnergyRing total={total} target={targets.calories} energyUnit={energyUnit} intro={intro} view={view}/>
          {/* The button lies over the ring, so the ring keeps its own spoken figures. */}
          <Button presentation="plain" className="energy-flip" aria-label={flip} title={flip} onClick={()=>setView(view==='remaining'?'current':'remaining')}>
            <ArrowLeftRight size={15} aria-hidden="true"/>
          </Button>
        </div>
        {/* The ring speaks both figures, so the one under it is for the eye. */}
        {other&&<p className="energy-other" aria-hidden="true">{other}</p>}
      </div>}
    <TodayMacros entries={entries} savedDay={savedDay} targets={targets} view={view}/>
  </section>;
}
