import {ChevronRight} from 'lucide-react';
import type {NutritionStore} from '../../useNutritionStore';
import {latestFigures} from '../../lib/bodyHighlights';
import {shortDate} from '../../lib/format';
import {unitsFor} from '../../lib/units';
import {useBodyGlance} from '../body/useBodyGlance';
import {Button} from '../ui/Button';
import {SkeletonBlock} from '../ui/Skeleton';

/** The newest body measurements and how each has moved since the record before it. */
export function BodyTile({store,onOpen}:{store:NutritionStore;onOpen:()=>void}){
  const state=store.state!;
  const {records,error}=useBodyGlance(state.id);
  const figures=latestFigures(records??[],unitsFor(state.settings).weight);
  const waiting=(store.local?.photoDrafts?.length??0)+(store.local?.bodyDrafts?.length??0);
  const spoken=figures.map(({label,value,unit,change})=>`${label} ${value}${unit==='%'?'%':` ${unit}`}${change?` ${change}`:''}`).join(', ');
  const note=records?'No measurements yet':error?'Not available right now':'';
  return <Button presentation="plain" className="panel glance-tile glance-body" onClick={onOpen}
    aria-label={`Body measurements and photos${spoken?`: ${spoken}`:''}${waiting?`, ${waiting} waiting to sync`:''}. Open details`}>
    <span className="glance-name">Body{waiting>0&&<small>{waiting} waiting to sync</small>}<ChevronRight size={16} aria-hidden="true"/></span>
    {figures.length>0?<span className="glance-measures" aria-hidden="true">{figures.map(({key,label,value,unit,change,since})=><span key={key}>
      <strong>{value}{unit==='%'?'%':<small> {unit}</small>}</strong>
      <small>{label}</small>
      <small className="glance-change">{change??'\u00a0'}{change&&since&&<span> since {shortDate(since)}</span>}</small>
    </span>)}</span>
    :<span className="glance-measures" aria-hidden="true"><span className="glance-measures-empty">{note?<small>{note}</small>:<SkeletonBlock width="70%" height={18}/>}</span></span>}
  </Button>;
}
