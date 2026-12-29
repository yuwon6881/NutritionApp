import {ChevronRight} from 'lucide-react';
import type {NutritionStore} from '../../useNutritionStore';
import {latestFigures} from '../../lib/bodyHighlights';
import {shortDate} from '../../lib/format';
import {unitsFor} from '../../lib/units';
import {useBodyGlance} from '../body/useBodyGlance';
import {Button} from '../ui/Button';
import {SkeletonLine} from '../ui/Skeleton';
import {useArrived} from '../ui/useArrived';

/** What a first record usually holds, named where its figures will stand. */
const FIRST_MEASURES=['Body fat','Waist','Hips'];

/** The newest body measurements and how each has moved since the record before it. */
export function BodyTile({store,onOpen}:{store:NutritionStore;onOpen:()=>void}){
  const state=store.state!;
  const {records,error}=useBodyGlance(state.id);
  const figures=latestFigures(records??[],unitsFor(state.settings).weight);
  const unsent=(store.local?.photoDrafts?.length??0)+(store.local?.bodyDrafts?.length??0);
  const waiting=!records&&!error;
  const arrived=useArrived(waiting);
  const [missing,hint]=records?['No measurements','Add a record to follow each change']:['Not available','Check your connection'];
  const spoken=waiting?'loading':figures.length?figures.map(({label,value,unit,change})=>`${label} ${value}${unit==='%'?'%':` ${unit}`}${change?` ${change}`:''}`).join(', '):missing.toLowerCase();
  return <Button presentation="plain" className={`panel glance-tile glance-body${records&&!figures.length?' is-unmeasured':''}`} aria-busy={waiting||undefined} data-arrived={arrived} onClick={onOpen}
    aria-label={`Body measurements and photos: ${spoken}${unsent?`, ${unsent} waiting to sync`:''}. Open details`}>
    <span className="glance-name">Body{unsent>0&&<small>{unsent} waiting to sync</small>}<ChevronRight size={16} aria-hidden="true"/></span>
    {waiting||figures.length?<span className="glance-measures" aria-hidden="true">{waiting
      ?FIRST_MEASURES.map(label=><span key={label}><strong><SkeletonLine width={64} height={16}/></strong><small><SkeletonLine width={48}/></small><small><SkeletonLine width={40}/></small></span>)
      :figures.map(({key,label,value,unit,change,since})=><span key={key}>
        <strong>{value}{unit==='%'?'%':<small> {unit}</small>}</strong>
        <small>{label}</small>
        <small className="glance-change">{change??'\u00a0'}{change&&since&&<>{' '}<span>since {shortDate(since)}</span></>}</small>
      </span>)}</span>
    :<>
      <span className="glance-figure glance-words"><strong>{missing}</strong></span>
      <small className="glance-note">{hint}</small>
      {records&&<span className="glance-unmeasured" aria-hidden="true">{FIRST_MEASURES.map(label=><small key={label}>{label}</small>)}</span>}
    </>}
  </Button>;
}
