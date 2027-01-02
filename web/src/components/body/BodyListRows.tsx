import {useEffect,useRef,useState} from 'react';
import {AlertTriangle,CloudOff,CloudUpload,Eye,ImageUp,Pencil,Ruler} from 'lucide-react';
import type {NutritionStore} from '../../useNutritionStore';
import type {BodyDraft,BodyRecord,PhysiqueAngle,PhysiqueDraft,PhysiquePhoto} from '../../types';
import {number,readableDate} from '../../lib/format';
import {allMeasurementKeys,angleLabel,angles,circumferenceUnitFor,fromCentimetres,measurementLabel,photoContentUrl} from '../../lib/bodyMeasurements';
import {bodyHighlights} from '../../lib/bodyHighlights';
import {Button} from '../ui/Button';
import {SkeletonBlock} from '../ui/Skeleton';

const measurementCount=(record:BodyRecord)=>allMeasurementKeys.filter(key=>record.measurements[key]!=null).length;

/** Measurements worth naming when a record holds none of the three highlights. */
function otherMeasurements(record:BodyRecord,weightUnit:'kg'|'lb'){
  const unit=circumferenceUnitFor(weightUnit);
  return allMeasurementKeys.filter(key=>record.measurements[key]!=null).slice(0,2)
    .map(key=>`${measurementLabel(key)} ${number(fromCentimetres(record.measurements[key]!,unit),1)} ${unit}`).join(' · ');
}

export function BodyHistoryRow({record,weightUnit,onOpen,onEdit}:{record:BodyRecord;weightUnit:'kg'|'lb';onOpen:()=>void;onEdit:(trigger:HTMLElement)=>void}){
  const preview=record.photos.find(photo=>photo.status==='complete');
  const count=measurementCount(record);
  const photos=record.photos.length;
  const highlights=bodyHighlights(record,weightUnit);
  const others=highlights.every(item=>item.value===null)?otherMeasurements(record,weightUnit):'';
  return <article className="body-history-row">
    <Button presentation="plain" className="body-history-main" onClick={onOpen}>
      <span className="body-history-text">
        <span className="body-history-date">{readableDate(record.date)}</span>
        <span className="body-history-meta">{count} measurement{count===1?'':'s'}{photos>0&&<span className="body-history-photos"> · {photos} photo{photos===1?'':'s'}</span>}</span>
        {others&&<span className="body-history-meta">{others}</span>}
      </span>{' '}
      <span className="body-history-figures">{highlights.map(({key,label,value,unit})=><span key={key} className="body-history-figure" data-absent={value===null||undefined}>
        <span>{label}</span>{' '}<strong>{value===null?'—':`${value}${unit==='%'?'%':` ${unit}`}`}</strong>{' '}
      </span>)}</span>
    </Button>
    {preview?<img className="body-history-thumb" loading="lazy" decoding="async" src={photoContentUrl(preview)} alt={'Body record '+readableDate(record.date)}/>
      :<div className="body-history-thumb body-history-thumb-empty" aria-hidden="true">{photos?<ImageUp size={18}/>:<Ruler size={18}/>}</div>}
    <Button variant="tertiary" size="icon" aria-label={`Edit body record from ${readableDate(record.date)}`} title="Edit" onClick={event=>onEdit(event.currentTarget)}><Pencil size={18} aria-hidden="true"/></Button>
  </article>;
}

/** True while drafts are on their way: nothing is waiting for a connection then, and there is nothing left to take back. */
export const sendingDrafts=(store:NutritionStore)=>store.sync.phase==='syncing'&&(store.sync.kind==='body'||store.sync.kind==='photo');

export function BodyDraftNotice({draft,store}:{draft:BodyDraft;store:NutritionStore}){
  const count=Object.values(draft.measurements).filter(value=>value!=null).length;
  const kind=draft.photoSet?'photo set':'Body record';
  const detail=draft.action==='delete'?'Delete pending':draft.photoSet?draft.photos.map(photo=>angleLabel(photo.angle)).join(', ')||'Photo set changes':count+' measurement'+(count===1?'':'s')+(draft.photos.length?' · '+draft.photos.length+' photo'+(draft.photos.length===1?'':'s'):'');
  const sending=!draft.error&&sendingDrafts(store);
  const Icon=draft.error?AlertTriangle:sending?CloudUpload:CloudOff;
  return <div className={`card-feedback ${draft.error?'warning':'info'} body-draft-notice`} role={draft.error?'alert':'status'}>
    <span className="card-feedback-icon" aria-hidden="true"><Icon size={18}/></span>
    <div className="card-feedback-content">
      <div className="card-feedback-copy">
        <strong>{readableDate(draft.date)} · {detail}</strong>
        <p>{draft.error??(sending?'Saved on this device and on its way to the server.':'Saved locally; syncing when connected.')}</p>
      </div>
      {!sending&&<div className="actions">{draft.error&&<Button size="sm" variant="secondary" onClick={()=>void store.retryBody(draft.mutationId)}>Retry {kind}</Button>}<Button size="sm" variant="tertiary" onClick={()=>void store.removeBodyDraft(draft.mutationId)}>Discard local {kind}</Button></div>}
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

export function PhotoSetRow({set,onEdit,onOpen}:{set:BodyRecord;onEdit:(set:BodyRecord,trigger:HTMLElement)=>void;onOpen:(angle?:PhysiqueAngle)=>void}){
  const date=readableDate(set.date);
  return <article className="photo-gallery-row">
    <div className="photo-gallery-row-heading"><h3>{date}</h3><div className="record-actions">
      <Button variant="tertiary" size="icon" aria-label={`View photo set from ${date}`} title="View" onClick={()=>onOpen()}><Eye size={18} aria-hidden="true"/></Button>
      <Button variant="tertiary" size="icon" aria-label={`Edit photo set from ${date}`} title="Edit" onClick={event=>onEdit(set,event.currentTarget)}><Pencil size={18} aria-hidden="true"/></Button>
    </div></div>
    <div className="photo-gallery-previews">{angles.map(angle=>{
      const photo=set.photos.find(item=>item.angle===angle);
      return <figure key={angle}>
        {photo?.status==='complete'
          ?<Button presentation="plain" className="photo-gallery-open" aria-label={`Open ${angle} view from ${date}`} onClick={()=>onOpen(angle)}><LazyPhoto photo={photo} label={`${angleLabel(angle)} view from ${date}`}/></Button>
          :<div className="photo-slot-empty"><span>{photo?'Upload pending':'Not uploaded'}</span></div>}
        <figcaption>{angleLabel(angle)}</figcaption>
      </figure>;
    })}</div>
  </article>;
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
  return <div className={kind==='gallery'?'photo-gallery-list':'body-history-list'} aria-busy="true">
    <p className="sr-only" role="status">{label}</p>
    {[0,1,2].map(index=>kind==='history'
      ?<div className="body-history-row body-skeleton-row" key={index}>
        <span className="body-history-main">
          <span className="body-history-text body-skeleton-lines"><SkeletonBlock width={96} height={16}/><SkeletonBlock width={128} height={11}/></span>
          <span className="body-history-figures">{[0,1,2].map(figure=><span key={figure} className="body-history-figure"><SkeletonBlock width={42} height={11}/><SkeletonBlock width={56} height={14}/></span>)}</span>
        </span>
        <SkeletonBlock className="body-history-thumb" width={64} height={80} radius={14}/>
        <SkeletonBlock width={28} height={14} className="body-skeleton-edit"/>
      </div>
      :<div className="photo-gallery-row" key={index}>
        <div className="photo-gallery-row-heading"><SkeletonBlock width={104} height={16}/><SkeletonBlock width={84} height={14}/></div>
        <div className="photo-gallery-previews">{angles.map(angle=><figure key={angle}><SkeletonBlock className="body-skeleton-photo" height={0} radius={18}/><figcaption>{angleLabel(angle)}</figcaption></figure>)}</div>
      </div>)}
  </div>;
}
