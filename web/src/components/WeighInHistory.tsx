import {useEffect,useMemo,useRef,useState,type CSSProperties} from 'react';
import {ChevronDown,CloudDownload,MoreHorizontal,Pencil,Trash2} from 'lucide-react';
import type {ProgressSummary,Weight} from '../types';
import {displayWeight,weightLabel,type unitsFor} from '../lib/units';
import {readoutDate,shortDate,weekdayShort} from '../lib/format';
import {changeSincePrevious,mergeWeighInRows} from '../lib/weighInList';
import {weightContextLabel} from '../lib/weightContext';
import {WeighInChange,WeighInContext,WeighInOutsideTrend} from './WeighInBadges';
import {Button} from './ui/Button';
import {EmptyState} from './ui/EmptyState';
import {ActionSheet,type ActionSheetOption} from './ui/ActionSheet';
import {CardFeedback} from './ui/CardFeedback';
import {WeighInRowOutline} from './ui/ChartSkeletons';
import {useWeighInHistory} from './useWeighInHistory';

type Units=ReturnType<typeof unitsFor>;

// A week of rows keeps the list short on a phone; older rows page in as the person scrolls on.
const INITIAL_ROWS=7;

/** The weigh-ins of the selected period, newest first, with edit and delete actions. */
export function WeighInHistory({summary,units,onEdit,onDelete,onLogWeight,pendingDeletes}:{summary:ProgressSummary;units:Units;onEdit:(weight:Weight,trigger:HTMLElement)=>void;onDelete:(weight:Weight,trigger:HTMLElement)=>void;onLogWeight?:(trigger?:HTMLElement|null)=>void;pendingDeletes:ReadonlySet<string>}){
  const stats=summary.weight.statistics;
  const unit=weightLabel(units.weight);
  const history=useWeighInHistory(summary.start,summary.end,summary.revision);
  const editable=useMemo(()=>mergeWeighInRows(summary.weight.editableWeighIns,history.items,pendingDeletes),[summary.weight.editableWeighIns,history.items,pendingDeletes]);
  // Include the closest weigh-in before the period so the earliest row shown still compares with it.
  const comparisonSeries=useMemo(()=>{
    const previous=summary.weight.previous;
    const series=summary.weight.series;
    return previous&&previous.date<summary.start&&(!series.length||previous.date<series[0].date)
      ?[previous,...series]
      :series;
  },[summary.weight.previous,summary.weight.series,summary.start]);
  // The period's own ends, so a place on the line stays put while older rows page in.
  const [lightest,heaviest]=[stats.minimumKg,stats.maximumKg];
  const spot=(kg:number)=>lightest==null||heaviest==null||heaviest-lightest<.05?null:Math.min(Math.max((kg-lightest)/(heaviest-lightest),0),1);
  const outliers=useMemo(()=>new Set(summary.weight.series.filter(point=>point.outsideTrend==='outlier').map(point=>point.date)),[summary.weight.series]);
  const [showAll,setShowAll]=useState(false);
  // The period's weigh-in count says whether older rows exist before any page has been read.
  const canLoad=history.hasMore&&(stats.count==null||editable.length<stats.count);
  const hasHidden=showAll?canLoad:editable.length>INITIAL_ROWS||canLoad;
  useEffect(()=>setShowAll(false),[summary.start,summary.end]);
  const loadMore=history.loadMore;
  const showMore=()=>{
    if(!showAll){setShowAll(true);if(editable.length<INITIAL_ROWS*2&&canLoad)loadMore();return;}
    if(canLoad)loadMore();
  };
  // Once the list is open, reaching its end reads the next page without another tap.
  const moreRef=useRef<HTMLDivElement>(null);
  const autoLoad=showAll&&canLoad&&!history.loading&&!history.error;
  useEffect(()=>{
    const element=moreRef.current;
    if(!autoLoad||!element||typeof IntersectionObserver==='undefined')return;
    const observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting))loadMore();},{rootMargin:'320px 0px'});
    observer.observe(element);
    return()=>observer.disconnect();
  },[autoLoad,loadMore]);
  const [menuTarget,setMenuTarget]=useState<{weight:Weight;trigger:HTMLElement}|null>(null);
  const [menuOpen,setMenuOpen]=useState(false);
  const shown=useMemo(()=>showAll?editable:editable.slice(0,INITIAL_ROWS),[editable,showAll]);
  const menuOptions:ActionSheetOption[]=useMemo(()=>menuTarget?[
    {id:'edit',label:'Edit weigh-in',icon:<Pencil size={20} aria-hidden="true"/>,onClick:()=>onEdit(menuTarget.weight,menuTarget.trigger)},
    {id:'delete',label:'Delete weigh-in',icon:<Trash2 size={20} aria-hidden="true"/>,variant:'destructive',onClick:()=>onDelete(menuTarget.weight,menuTarget.trigger)},
  ]:[],[menuTarget,onEdit,onDelete]);
  return <>
    <section id="dashboard-weight-history" className="weight-history-panel" aria-labelledby="latest-weigh-ins-title">
      <div className="section-heading"><div><h2 id="latest-weigh-ins-title">Latest weigh-ins</h2></div></div>
      {editable.length?<><ul className="weigh-in-list">{shown.map(weight=>{
        const change=changeSincePrevious(comparisonSeries,weight.date,weight.kg,units.weight);
        const spoken=readoutDate(weight.date);
        const at=spot(weight.kg);
        return <li className="weigh-in-row" key={weight.id}>
          <time className="weigh-in-date" dateTime={weight.date}><strong>{shortDate(weight.date)}</strong> <span>{weekdayShort(weight.date)}</span></time>
          <p className="weigh-in-kg">
            <span className="figure">{displayWeight(weight.kg,units.weight,1)}</span> <span className="unit">{unit}</span>
            {/* The source rides beside the value as an icon so every row keeps the same one-line change text. */}
            {weight.source==='google_health'&&<span className="weigh-in-source" title="From Google Health"><CloudDownload size={13} aria-hidden="true"/><span className="sr-only">, from Google Health</span></span>}
          </p>
          {at!=null&&<span className="weigh-in-spot" aria-hidden="true" style={{'--at':at} as CSSProperties}><i/></span>}
          {/* The line is there with or without words in it, and only the earliest weigh-in ever has no change to show. */}
          <p className="weigh-in-meta">
            {change!=null&&<WeighInChange change={change} unit={unit}/>}
            {weight.context&&<WeighInContext context={weight.context}/>}
            {outliers.has(weight.date)&&<WeighInOutsideTrend/>}
          </p>
          <div className="weigh-in-actions">
            <Button variant="tertiary" size="icon" aria-label={`More actions for weigh-in from ${spoken}`} onClick={event=>{setMenuTarget({weight,trigger:event.currentTarget});setMenuOpen(true);}}><MoreHorizontal size={17} aria-hidden="true"/></Button>
          </div>
        </li>;
      })}</ul>
      {showAll&&history.loading&&<div className="weigh-in-loading" role="status" aria-busy="true"><span className="sr-only">Loading older weigh-ins</span>
        <WeighInRowOutline/><WeighInRowOutline/>
      </div>}
      {showAll&&history.error&&<CardFeedback title="Older weigh-ins unavailable" message={history.error} action={{label:'Retry',onClick:loadMore,disabled:history.loading}}/>}
      {(hasHidden||showAll)&&editable.length>INITIAL_ROWS-1&&<div className="weigh-in-more" ref={moreRef}>
        <p className="weigh-in-count"><span className="sr-only">Showing </span>{shown.length}{stats.count!=null&&` of ${Math.max(stats.count,editable.length)}`}</p>
        {hasHidden?<Button variant="secondary" aria-expanded={showAll} disabled={history.loading} onClick={showMore}><span>Show more</span><ChevronDown size={15} className="disclosure-chevron disclosure-chevron-static" aria-hidden="true"/></Button>
          :<Button variant="secondary" aria-expanded={showAll} onClick={()=>setShowAll(false)}><span>Show fewer</span><ChevronDown size={15} className="disclosure-chevron disclosure-chevron-static is-open" aria-hidden="true"/></Button>}
      </div>}</>
      :<EmptyState title={summary.weight.previous?'No weigh-ins in this period':'No weigh-ins'} description={summary.weight.previous?'Pick a longer period or add one.':'Your weigh-ins are listed here.'} action={onLogWeight&&<Button variant="secondary" onClick={event=>onLogWeight(event.currentTarget)}>Add weigh-in</Button>}/>}
    </section>
    <ActionSheet isOpen={menuOpen} onClose={()=>setMenuOpen(false)} restoreFocus={menuTarget?.trigger} title="Weigh-in" subtitle={menuTarget?[readoutDate(menuTarget.weight.date),weightContextLabel(menuTarget.weight.context)].filter(Boolean).join(' · '):undefined} options={menuOptions}/>
  </>;
}
