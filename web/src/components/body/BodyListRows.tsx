import {useEffect,useRef,useState} from 'react';
import {AlertTriangle,CloudOff} from 'lucide-react';
import type {NutritionStore} from '../../useNutritionStore';
import type {BodyDraft,BodyRecord,PhysiqueDraft,PhysiquePhoto} from '../../types';
import {number,readableDate} from '../../lib/format';
import {allMeasurementKeys,angleLabel,angles,circumferenceUnitFor,fromCentimetres,measurementLabel,photoContentUrl} from '../../lib/bodyMeasurements';
import {Button} from '../ui/Button';
import {SkeletonBlock} from '../ui/Skeleton';

const measurementCount=(record:BodyRecord)=>allMeasurementKeys.filter(key=>record.measurements[key]!=null).length;

export function BodyHistoryRow({record,weightUnit,onOpen,onEdit}:{record:BodyRecord;weightUnit:'kg'|'lb';onOpen:()=>void;onEdit:(trigger:HTMLElement)=>void}){
  const unit=circumferenceUnitFor(weightUnit);
  const preview=record.photos.find(photo=>photo.status==='complete');
  const count=measurementCount(record);
  const summary=allMeasurementKeys.filter(key=>record.measurements[key]!=null).slice(0,2).map(key=>measurementLabel(key)+' '+number(key==='bodyFatPercent'?record.measurements[key]:fromCentimetres(record.measurements[key]!,unit),1)+(key==='bodyFatPercent'?'%':' '+unit)).join(' · ');
  return <article className="body-history-row">
    <Button presentation="plain" className="body-history-main" onClick={onOpen}>
      <span className="body-history-date">{readableDate(record.date)}</span>
      <span className="body-history-meta">{count} measurement{count===1?'':'s'}{record.photos.length?' · '+record.photos.length+' photo'+(record.photos.length===1?'':'s'):''}</span>
      {summary&&<span className="body-history-meta">{summary}</span>}
      {record.weightContext.provenance!=='legacy-unavailable'&&<span className="body-history-meta body-history-snapshot">Weight snapshot {record.weightContext.scaleKg==null&&record.weightContext.trendKg==null?'unavailable':'attached'}</span>}
    </Button>
    {preview?<img className="body-history-thumb" loading="lazy" decoding="async" src={photoContentUrl(preview)} alt={'Body record '+readableDate(record.date)}/>:<div className="body-history-thumb body-history-thumb-empty" aria-hidden="true">{record.photos.length?'Upload pending':'No photo'}</div>}
    <Button variant="tertiary" size="md" onClick={event=>onEdit(event.currentTarget)}>Edit</Button>
  </article>;
}

export function BodyDraftNotice({draft,store}:{draft:BodyDraft;store:NutritionStore}){
  const count=Object.values(draft.measurements).filter(value=>value!=null).length;
  const kind=draft.photoSet?'photo set':'Body record';
  const detail=draft.action==='delete'?'Delete pending':draft.photoSet?draft.photos.map(photo=>angleLabel(photo.angle)).join(', ')||'Photo set changes':count+' measurement'+(count===1?'':'s')+(draft.photos.length?' · '+draft.photos.length+' photo'+(draft.photos.length===1?'':'s'):'');
  const Icon=draft.error?AlertTriangle:CloudOff;
  return <div className={`card-feedback ${draft.error?'warning':'info'} body-draft-notice`} role={draft.error?'alert':'status'}>
    <span className="card-feedback-icon" aria-hidden="true"><Icon size={18}/></span>
    <div className="card-feedback-content">
      <div className="card-feedback-copy">
        <strong>{readableDate(draft.date)} · {detail}</strong>
        <p>{draft.error??'Saved locally; syncing when connected.'}</p>
      </div>
      <div className="actions">{draft.error&&<Button size="sm" variant="secondary" onClick={()=>void store.retryBody(draft.mutationId)}>Retry {kind}</Button>}<Button size="sm" variant="tertiary" onClick={()=>void store.removeBodyDraft(draft.mutationId)}>Discard local {kind}</Button></div>
    </div>
  </div>;
}

export function PhotoDraftNotice({draft,store}:{draft:PhysiqueDraft;store:NutritionStore}){
  const Icon=draft.error?AlertTriangle:CloudOff;
  return <div className={`card-feedback ${draft.error?'warning':'info'} body-draft-notice`} role={draft.error?'alert':'status'}>
    <span className="card-feedback-icon" aria-hidden="true"><Icon size={18}/></span>
    <div className="card-feedback-content">
      <div className="card-feedback-copy">
        <strong>{readableDate(draft.date)} · {draft.photos.map(photo=>angleLabel(photo.angle)).join(', ')||'No views'}</strong>
        <p>{draft.error??'Uploading when connected.'}</p>
      </div>
      <div className="actions">{draft.error&&<Button size="sm" variant="secondary" onClick={()=>void store.retryPhoto(draft.versionId??draft.id)}>Retry photo set</Button>}<Button size="sm" variant="tertiary" onClick={()=>void store.removePhotoDraft(draft.versionId??draft.id)}>Discard local photo set</Button></div>
    </div>
  </div>;
}

export function PhotoSetRow({set,onEdit,onOpen}:{set:BodyRecord;onEdit:(set:BodyRecord,trigger:HTMLElement)=>void;onOpen:()=>void}){
  return <article className="photo-gallery-row"><div className="photo-gallery-row-heading"><h3>{readableDate(set.date)}</h3><div className="physique-hub-actions"><Button variant="tertiary" aria-label={`View photo set from ${readableDate(set.date)}`} onClick={onOpen}>View</Button><Button variant="tertiary" onClick={event=>onEdit(set,event.currentTarget)}>Edit</Button></div></div><div className="photo-gallery-previews">{angles.map(angle=>{
    const photo=set.photos.find(item=>item.angle===angle);
    return <figure key={angle}>{photo?.status==='complete'?<><LazyPhoto photo={photo} label={angleLabel(angle)+' view from '+readableDate(set.date)}/><figcaption>{angleLabel(angle)}</figcaption></>:<div className="photo-slot-empty"><strong>{angleLabel(angle)}</strong><span>{photo?'Upload pending':'Not uploaded'}</span></div>}</figure>;
  })}</div></article>;
}

function LazyPhoto({photo,label}:{photo:PhysiquePhoto;label:string}){
  const ref=useRef<HTMLDivElement>(null);const [near,setNear]=useState(false);
  useEffect(()=>{
    if(!ref.current)return;
    // Track visibility continuously: an image far off screen is unmounted so a long gallery never holds every decoded bitmap.
    const observer=new IntersectionObserver(entries=>{const latest=entries.at(-1);if(latest)setNear(latest.isIntersecting);},{rootMargin:'480px'});
    observer.observe(ref.current);return()=>observer.disconnect();
  },[]);
  return <div ref={ref} className="photo-lazy-frame">{near?<img loading="lazy" decoding="async" src={photoContentUrl(photo)} alt={label}/>:<div className="photo-lazy-placeholder"/>}</div>;
}

/** Placeholder rows shaped like history rows or gallery sets so loading does not jump. */
export function BodyListSkeleton({kind,label}:{kind:'history'|'gallery';label:string}){
  return <div className="body-list-skeleton" aria-busy="true">
    <p className="sr-only" role="status">{label}</p>
    {[0,1,2].map(index=>kind==='history'
      ?<div className="body-history-row body-skeleton-row" key={index}><span className="body-skeleton-lines"><SkeletonBlock width="38%" height={16}/><SkeletonBlock width="70%" height={11}/><SkeletonBlock width="55%" height={11}/></span><SkeletonBlock className="body-history-thumb" width={72} height={88} radius={10}/><span/></div>
      :<div className="photo-gallery-row" key={index}><SkeletonBlock width="30%" height={16}/><div className="photo-gallery-previews">{angles.map(angle=><SkeletonBlock key={angle} className="body-skeleton-photo" height={0} radius={10}/>)}</div></div>)}
  </div>;
}
