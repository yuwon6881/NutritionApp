import {useRef,useState} from 'react';
import type {NutritionStore} from '../../useNutritionStore';
import type {Day,EnergyUnit,Entry,TodayNutritionView} from '../../types';
import type {CheckInSchedule} from '../../lib/checkIn';
import {displayEnergy,energyLabel} from '../../lib/units';
import {Button} from '../ui/Button';
import {SwipeCarousel,type CarouselSlide} from '../ui/SwipeCarousel';
import {CheckInButton} from '../CheckInButton';
import {GoalReachedOrb} from '../GoalReachedOrb';
import {EnergyOverview} from '../EnergyOverview';
import {TodayMacros} from './TodayMacros';

type DayTargets={calories:number|null;protein:number|null;carbs:number|null;fat:number|null};

/**
 * Today's Energy and Macronutrients card: swipe (or step with the pager) between Remaining, which
 * centres what is left against each target, and Current, which centres what has been logged today.
 * The choice persists in settings across devices, mirroring the chart cards below.
 */
export function TodayNutritionCard({
  store,
  entries,
  savedDay,
  total,
  targets,
  energyUnit,
  intro,
  goalDecision,
  checkIn,
  checkInReady,
  onOpenCheckIn,
  onOpenGoal,
  onFoodLog,
  onLogFood,
  view:controlledView,
  onView:onControlledView,
}:{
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
  onFoodLog?:()=>void;
  onLogFood?:(trigger?:HTMLElement|null)=>void;
  view?:TodayNutritionView;
  onView?:(view:TodayNutritionView)=>void;
}){
  const [pending,setPending]=useState<{view:TodayNutritionView;token:number}|null>(null);
  const tokenRef=useRef(0);
  const state=store.state!;
  const savedView=state.settings?.todayNutritionView??'remaining';
  const activeView=controlledView??pending?.view??savedView;

  const handleViewChange=(next:string)=>{
    const view=next as TodayNutritionView;
    onControlledView?.(view);
    if(!controlledView&&view!==activeView){
      const token=++tokenRef.current;
      setPending({view,token});
      void Promise.resolve(store.mutate({
        kind:'settings',
        recordId:state.id,
        expectedRevision:state.settings?.revision??0,
        data:{todayNutritionView:view},
        delete:false
      })).finally(()=>{
        setPending(current=>current?.token===token?null:current);
      });
    }
  };

  const renderSlide=(view:TodayNutritionView)=><div className="daily-grid">
    {goalDecision
      ?<article className="panel energy-panel">
        <div>
          <p className="eyebrow">Energy</p>
          <h2>{displayEnergy(total,energyUnit)} <span className="unit">{energyLabel(energyUnit)} logged</span></h2>
          <p>Your goal is reached. Open it to choose what comes next.</p>
        </div>
        <div className="energy-check-in"><GoalReachedOrb onClick={onOpenGoal}/><p className="energy-check-in-label">Goal complete</p></div>
      </article>
      :checkInReady&&checkIn
      ?<article className="panel energy-panel">
        <div>
          <p className="eyebrow">Energy</p>
          <h2>{displayEnergy(total,energyUnit)} <span className="unit">{energyLabel(energyUnit)} logged</span></h2>
          <p>Review your check-in to see today's target</p>
        </div>
        <div className="energy-check-in"><CheckInButton schedule={checkIn} label="Review this week" onClick={onOpenCheckIn}/><p className="energy-check-in-label">Check-in ready</p></div>
      </article>
      :<article className="panel energy-panel energy-panel-overview">
        <div className="dashboard-panel-head">
          <p className="eyebrow">Energy</p>
          {onFoodLog&&<Button variant="tertiary" size="sm" className="dashboard-inline-action" aria-label="Open Food Log from Energy" onClick={onFoodLog}>Open diary</Button>}
        </div>
        <EnergyOverview total={total} target={targets.calories} energyUnit={energyUnit} intro={intro} view={view}/>
      </article>}
    <TodayMacros entries={entries} savedDay={savedDay} targets={targets} onLogFood={onLogFood} view={view}/>
  </div>;

  const slides:CarouselSlide[]=[
    {id:'remaining',ariaLabel:'Remaining',content:renderSlide('remaining')},
    {id:'current',ariaLabel:'Current',content:renderSlide('current')},
  ];

  return <section className="panel today-nutrition-card" aria-label="Today nutrition">
    <SwipeCarousel label="Today nutrition view" slides={slides} activeId={activeView} onChange={handleViewChange}/>
  </section>;
}
