import {NotebookText,Plus} from 'lucide-react';
import type {NutritionStore} from '../../useNutritionStore';
import type {Day,EnergyUnit,Entry,TodayNutritionView} from '../../types';
import type {CheckInSchedule} from '../../lib/checkIn';
import {Button} from '../ui/Button';
import {SwipeCarousel,type CarouselSlide} from '../ui/SwipeCarousel';
import {CheckInButton} from '../CheckInButton';
import {GoalReachedOrb} from '../GoalReachedOrb';
import {EnergyOverview} from '../EnergyOverview';
import {TodayMacros} from './TodayMacros';
import {useCardView} from './useCardView';

type DayTargets={calories:number|null;protein:number|null;carbs:number|null;fat:number|null};

/**
 * Today's Energy and Macronutrients card: swipe (or use the tabs) between Remaining, which
 * centres what is left against each target, and Logged, which centres what has been logged today.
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
  const [activeView,handleViewChange]=useCardView<TodayNutritionView>(store,'todayNutritionView','remaining',controlledView,onControlledView);

  const renderSlide=(view:TodayNutritionView)=><div className="daily-grid">
    {goalDecision
      ?<article className="panel energy-panel energy-prompt">
        <div className="energy-prompt-copy">
          <p className="eyebrow">Energy</p>
          <h2 className="energy-prompt-title">Goal reached</h2>
          <p className="energy-prompt-status"><span className="energy-prompt-dot" aria-hidden="true"/>Choose what comes next</p>
        </div>
        <div className="energy-check-in"><GoalReachedOrb onClick={onOpenGoal}/><p className="energy-check-in-label">Goal complete</p></div>
      </article>
      :checkInReady&&checkIn
      ?<article className="panel energy-panel energy-prompt">
        <div className="energy-prompt-copy">
          <p className="eyebrow">Energy</p>
          <h2 className="energy-prompt-title">Weekly <span>check-in</span></h2>
          <p className="energy-prompt-status"><span className="energy-prompt-dot" aria-hidden="true"/>Ready to review</p>
        </div>
        <div className="energy-check-in"><CheckInButton schedule={checkIn} label="Review this week" onClick={onOpenCheckIn}/><p className="energy-check-in-label">Review</p></div>
      </article>
      :<article className="panel energy-panel energy-panel-overview">
        <h3 className="sr-only">Energy</h3>
        <EnergyOverview total={total} target={targets.calories} energyUnit={energyUnit} intro={intro} view={view}/>
      </article>}
    <TodayMacros entries={entries} savedDay={savedDay} targets={targets} view={view}/>
  </div>;

  // One pair of actions serves both views; a prompt that replaces the ring leaves only Add food.
  const prompting=goalDecision||(checkInReady&&Boolean(checkIn));
  const actions=(onFoodLog||onLogFood)&&<div className="today-nutrition-actions">
    {onFoodLog&&!prompting&&<Button variant="tertiary" size="sm" className="dashboard-inline-action" aria-label="Open Food Log from Energy" onClick={onFoodLog}><NotebookText className="narrow-icon" size={18} aria-hidden="true"/><span className="wide-word">Open diary</span></Button>}
    {onLogFood&&<Button variant="tertiary" size="sm" className="dashboard-inline-action dashboard-add-action" aria-label="Log food from Dashboard" onClick={event=>onLogFood(event.currentTarget)}><Plus size={16} aria-hidden="true"/><span>Add<span className="wide-word"> food</span></span></Button>}
  </div>;

  const slides:CarouselSlide[]=[
    {id:'remaining',ariaLabel:'Remaining',content:renderSlide('remaining')},
    {id:'current',ariaLabel:'Logged',content:renderSlide('current')},
  ];

  return <section className="panel today-nutrition-card" aria-label="Today nutrition">
    <SwipeCarousel label="Today nutrition view" slides={slides} activeId={activeView} onChange={handleViewChange} toolbar={actions}/>
  </section>;
}
