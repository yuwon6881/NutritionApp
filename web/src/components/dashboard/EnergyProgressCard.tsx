import {useState} from 'react';
import type {NutritionStore} from '../../useNutritionStore';
import type {EnergyChartView,ProgressPeriod} from '../../types';
import {today} from '../../lib/format';
import {unitsFor} from '../../lib/units';
import {progressPeriodOptions,progressRange} from '../../lib/progress';
import {SelectField} from '../ui/Field';
import {InfoHint} from '../ui/InfoHint';
import {SwipeCarousel,type CarouselSlide} from '../ui/SwipeCarousel';
import {useDelayedPending} from '../ui/useDelayedPending';
import {useBarViewport} from '../ui/useBarViewport';
import {EnergyBalance} from '../EnergyBalance';
import {MaintenanceChart} from '../MaintenanceChart';
import {CoachingProgress} from '../CoachingProgress';
import type {useProgressSummary} from '../../useProgressSummary';

/**
 * Energy over a chosen period: swipe between logged intake against maintenance, the surplus or
 * deficit it leaves, the maintenance estimate itself, and the coach's guidance.
 */
export function EnergyProgressCard({store,period,onPeriod,progress:energy}:{store:NutritionStore;period:ProgressPeriod;onPeriod:(period:ProgressPeriod)=>void;progress:ReturnType<typeof useProgressSummary>}){
  const state=store.state!;
  const pending=useDelayedPending(energy.loading&&Boolean(energy.summary));
  const units=unitsFor(state.settings);
  const range=energy.summary??progressRange(energy.displayedPeriod,today(state.profile?.timeZone),state.start);
  const estimates=energy.summary?.energy.estimates??state.energyEstimates??[];

  const activeView=state.settings?.energyChartView??'intake';

  const handleViewChange=(newView:string)=>{
    if(newView!==activeView){
      void store.mutate({
        kind:'settings',
        recordId:state.id,
        expectedRevision:state.settings?.revision??0,
        data:{energyChartView:newView as EnergyChartView},
        delete:false
      });
    }
  };

  const rows=energy.summary?.energy.series??[];
  const rangeKey=`${energy.displayedPeriod}:${range.start}:${range.end}`;
  const viewport=useBarViewport(rows.length,undefined,rangeKey);
  const [selection,setSelection]=useState<{rangeKey:string;index:number}>();
  const [mode,setMode]=useState<'average'|'total'>('average');
  const scrubIndex=selection?.rangeKey===rangeKey?selection.index:Math.max(0,rows.length-1);

  const balance=(view:'intake'|'balance')=><EnergyBalance store={store} view={view} summary={energy.summary} error={energy.error} viewport={viewport} selectedIndex={scrubIndex} onSelectIndex={index=>setSelection({rangeKey,index})} mode={mode} onMode={setMode}/>;
  const slides:CarouselSlide[]=[
    {id:'intake',ariaLabel:'Intake',content:balance('intake')},
    {id:'balance',ariaLabel:'Surplus or deficit',content:balance('balance')},
    {id:'maintenance',ariaLabel:'Maintenance',content:<MaintenanceChart key={rangeKey} points={estimates} energyUnit={units.energy} rangeStart={range.start} rangeEnd={range.end}/>},
    {id:'coaching',ariaLabel:'Coaching guidance',content:<CoachingProgress key={rangeKey} store={store} points={estimates} rangeStart={range.start} rangeEnd={range.end}/>},
  ];
  const groupedEnergy=Boolean(energy.summary&&energy.summary.grouping.energy!=='daily');
  const infoNote=activeView==='maintenance'
    ?{label:'About maintenance estimates',text:'Estimates older than 90 days are historical. Later diary edits do not recalculate them.'}
    :(activeView==='intake'||activeView==='balance')&&groupedEnergy
      ?{label:'About grouped energy figures',text:'Intake uses logged days. Balance uses complete days with a maintenance estimate. Older estimates stay as recorded after 90 days.'}
      :null;
  return <section className="panel dashboard-wide-card energy-progress-card" aria-labelledby="dashboard-energy-title" data-pending={pending||undefined}>
    <div className="dashboard-card-head">
      <div className="dashboard-card-title-row">
        <h3 id="dashboard-energy-title" className="dashboard-card-title">Energy</h3>
        {infoNote&&<InfoHint label={infoNote.label} text={infoNote.text}/>}
      </div>
    </div>
    <SwipeCarousel label="Energy view" slides={slides} activeId={activeView} onChange={handleViewChange} toolbar={<SelectField className="select-compact" label="Energy history period" value={period} onChange={value=>onPeriod(value as ProgressPeriod)}>
      {progressPeriodOptions.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}
    </SelectField>}/>
  </section>;
}
