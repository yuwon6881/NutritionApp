import {Fragment,useState,type ReactNode} from 'react';
import {ArrowLeftRight,Calendar,Scale} from 'lucide-react';
import type {BodyMeasurementKey,BodyRecord,PhysiqueAngle} from '../types';
import {Button} from './ui/Button';
import {EmptyState} from './ui/EmptyState';
import {PageTitle} from './ui/PageBack';
import {SegmentedControl} from './ui/SegmentedControl';
import {SkeletonBlock,SkeletonRegion} from './ui/Skeleton';
import {displayWeight,signedWeight,weightLabel} from '../lib/units';
import {signedChange} from '../lib/bodyHighlights';
import {number,readableDate} from '../lib/format';
import {angleLabel,angles,bodyFatMethods,circumferenceUnitFor,measurementGroups,measurementLabel,photoContentUrl} from '../lib/bodyMeasurements';
import {CompareOverlay} from './CompareOverlay';
import {CompareRecordPicker} from './body/CompareRecordPicker';
import {windowTier} from '../lib/breakpoints';

const change=(value:number)=>signedChange(value)??'0';

type CompareMode='all'|'photos'|'measurements';

export interface BodyCompareProps{
  records:BodyRecord[];
  initialPastIndex?:number;
  initialPresentIndex?:number;
  weightUnit:'kg'|'lb';
  backLabel:string;
  onBack:()=>void;
  onEditRecord:(record:BodyRecord)=>void;
}


function CompareHeading({backLabel,onBack,children}:{backLabel:string;onBack:()=>void;children?:ReactNode}){
  return <header className="page-heading photo-view-heading body-compare-heading">
    <PageTitle back={backLabel} onBack={onBack}><h2>Compare</h2></PageTitle>
    {children&&<div className="body-compare-header-actions">{children}</div>}
  </header>;
}

/** Placeholder shaped like the pickers, the summary strip and the photos, under the real heading. */
export function BodyCompareSkeleton({backLabel,onBack}:{backLabel:string;onBack:()=>void}){
  return <>
    <CompareHeading backLabel={backLabel} onBack={onBack}/>
    <SkeletonRegion label="Loading your records…" className="panel body-compare-panel body-compare-skeleton">
      <SkeletonBlock height={76} radius={18}/>
      <SkeletonBlock height={56} radius={18}/>
      <SkeletonBlock width="60%" height={44} radius={14}/>
      <SkeletonBlock height={360} radius={20}/>
    </SkeletonRegion>
  </>;
}

export function BodyCompare({records,initialPastIndex,initialPresentIndex,weightUnit,backLabel,onBack,onEditRecord}:BodyCompareProps){
  // Sorted descending (newest first).
  const sorted=records;
  const defaultPresentId=sorted[initialPresentIndex??0]?.id??sorted[0]?.id??'';
  const defaultPastId=sorted[initialPastIndex??(sorted.length>1?sorted.length-1:0)]?.id??sorted[1]?.id??sorted[0]?.id??'';

  const [presentId,setPresentId]=useState(defaultPresentId);
  // Phones default to the overlay: two stacked thumbnails are too far apart to compare.
  const [photoLayout,setPhotoLayout]=useState<'overlay'|'side'>(()=>typeof window!=='undefined'&&windowTier(window.innerWidth)==='compact'?'overlay':'side');
  const [pastId,setPastId]=useState(defaultPastId);
  const [angle,setAngle]=useState<PhysiqueAngle>('front');
  const [mode,setMode]=useState<CompareMode>('all');
  const [unit,setUnit]=useState<'cm'|'in'>(()=>circumferenceUnitFor(weightUnit));

  const presentRecord=sorted.find(r=>r.id===presentId)??sorted[0];
  const pastRecord=sorted.find(r=>r.id===pastId)??(sorted.length>1?sorted[sorted.length-1]:sorted[0]);

  if(sorted.length<2){
    return <>
      <CompareHeading backLabel={backLabel} onBack={onBack}/>
      <EmptyState size="card" icon={Scale} title="At least 2 records required" description="Add another record to compare." action={<Button variant="secondary" onClick={onBack}>Return to records</Button>}/>
    </>;
  }

  // A measurement neither record holds has nothing to compare, so it takes no row.
  const known=(key:BodyMeasurementKey)=>pastRecord.measurements[key]!=null||presentRecord.measurements[key]!=null;
  const groups=measurementGroups.map(([group,keys])=>[group,keys.filter(known)] as const).filter(([,keys])=>keys.length>0);
  const swapDates=()=>{setPresentId(pastId);setPastId(presentId);};
  const daysBetween=Math.abs(Math.round((new Date(presentRecord.date).getTime()-new Date(pastRecord.date).getTime())/(1000*60*60*24)));
  const presentPhoto=presentRecord.photos.find(p=>p.angle===angle&&p.status==='complete');
  const pastPhoto=pastRecord.photos.find(p=>p.angle===angle&&p.status==='complete');
  const bothPhotos=Boolean(pastPhoto&&presentPhoto);

  const scaleDiff=presentRecord.weightContext.scaleKg!=null&&pastRecord.weightContext.scaleKg!=null?presentRecord.weightContext.scaleKg-pastRecord.weightContext.scaleKg:null;
  const trendDiff=presentRecord.weightContext.trendKg!=null&&pastRecord.weightContext.trendKg!=null?presentRecord.weightContext.trendKg-pastRecord.weightContext.trendKg:null;
  const sameMethod=(presentRecord.bodyFatMethod??null)===(pastRecord.bodyFatMethod??null);
  const bfDiff=sameMethod&&presentRecord.measurements.bodyFatPercent!=null&&pastRecord.measurements.bodyFatPercent!=null?presentRecord.measurements.bodyFatPercent-pastRecord.measurements.bodyFatPercent:null;

  const formatLength=(cm:number|null)=>cm==null?'—':number(unit==='in'?cm/2.54:cm,1)+' '+unit;
  const formatDelta=(key:BodyMeasurementKey)=>{
    const now=presentRecord.measurements[key];const prev=pastRecord.measurements[key];
    if(now==null||prev==null)return null;
    return {value:now-prev,text:change(unit==='in'?(now-prev)/2.54:now-prev)+' '+unit};
  };
  const formatBodyFat=(record:BodyRecord)=>{
    const percent=record.measurements.bodyFatPercent;
    if(percent==null)return '—';
    const method=record.bodyFatMethod;
    return number(percent,1)+'%'+(method?' · '+bodyFatMethods[method]:'');
  };
  const weight=(kg:number|null)=>kg!=null?displayWeight(kg,weightUnit,1)+' '+weightLabel(weightUnit):'—';

  const photoCard=(side:'Past'|'Present',record:BodyRecord,photo:typeof pastPhoto)=><article className="compare-photo-card">
    <div className="compare-photo-card-head">
      <span className={`tag ${side==='Past'?'past-tag':'present-tag'}`}>{side}</span>
      <strong>{readableDate(record.date)}</strong>
      <Button variant="tertiary" size="sm" onClick={()=>onEditRecord(record)} aria-label={`Edit ${side.toLowerCase()} record from ${readableDate(record.date)}`}>Edit</Button>
    </div>
    <div className="compare-photo-frame">
      {photo?<img key={photoContentUrl(photo)} className="body-photo-frame-image" src={photoContentUrl(photo)} alt={`${side} ${angleLabel(angle)} physique from ${record.date}`}/>:<div className="photo-slot-empty"><strong>{angleLabel(angle)}</strong><span>Not uploaded</span></div>}
    </div>
    <footer className="compare-photo-card-foot">
      <span>Scale: {weight(record.weightContext.scaleKg)}</span>
      <span>Trend: {weight(record.weightContext.trendKg)}</span>
      {record.measurements.bodyFatPercent!=null&&<span>Body fat: {formatBodyFat(record)}</span>}
    </footer>
  </article>;

  const row=(key:string,label:string,past:string,present:string,delta:{value:number;text:string}|null)=><tr key={key}>
    <th scope="row">{label}</th>
    <td data-label="Past">{past}</td>
    <td data-label="Present">{present}</td>
    <td data-label="Change">{delta?<span className={`compare-delta-badge ${Math.abs(delta.value)<0.05?'neutral':delta.value<0?'negative':'positive'}`}>{delta.text}</span>:'—'}</td>
  </tr>;

  return <>
    <CompareHeading backLabel={backLabel} onBack={onBack}>
      <SegmentedControl<'cm'|'in'> id="compare-unit-toggle" label="Measurement unit" value={unit} onChange={setUnit} options={[{value:'cm',label:'cm'},{value:'in',label:'in'}]}/>
    </CompareHeading>
    <section className="panel body-compare-panel">

    <div className="body-compare-selectors-bar">
      <CompareRecordPicker role="Past" records={sorted} value={pastRecord.id} onChange={setPastId}/>
      <div className="compare-swap-col">
        <Button variant="tertiary" size="md" className="compare-swap-btn" aria-label="Swap past and present records" onClick={swapDates}>
          <ArrowLeftRight size={16} aria-hidden="true"/><span className="compare-swap-label">Swap dates</span>
        </Button>
      </div>
      <CompareRecordPicker role="Present" records={sorted} value={presentRecord.id} onChange={setPresentId}/>
    </div>

    <div className="body-compare-meta-strip">
      <span className="compare-days-badge"><Calendar size={14} aria-hidden="true"/>{daysBetween} {daysBetween===1?'day':'days'} apart</span>
      <div className="compare-meta-pills">
        {scaleDiff!=null&&<span className="compare-pill">Scale: <strong>{signedWeight(scaleDiff,weightUnit)} {weightLabel(weightUnit)}</strong></span>}
        {trendDiff!=null&&<span className="compare-pill">Trend: <strong>{signedWeight(trendDiff,weightUnit)} {weightLabel(weightUnit)}</strong></span>}
        {bfDiff!=null&&<span className="compare-pill">Body fat: <strong>{change(bfDiff)} pp</strong></span>}
      </div>
    </div>

    <SegmentedControl<CompareMode> className="section-segments compare-mode-segments" label="Comparison mode" value={mode} onChange={setMode} options={[{value:'all',label:'All'},{value:'photos',label:'Photos'},{value:'measurements',label:'Measurements'}]}/>

    {(mode==='all'||mode==='photos')&&<div className="compare-photos-section">
      <div className="section-heading">
        <div><h3>Physique comparison</h3><p>{bothPhotos&&photoLayout==='overlay'?'Move the divider':'Side-by-side view'} for the {angleLabel(angle).toLowerCase()} angle.</p></div>
        <SegmentedControl<PhysiqueAngle> quiet className="photo-angle-selector" label="Photo angle" value={angle} onChange={setAngle} options={angles.map(a=>({value:a,label:angleLabel(a)}))}/>
      </div>
      {bothPhotos&&<SegmentedControl<'overlay'|'side'> quiet className="compare-layout-segments" label="Photo layout" value={photoLayout} onChange={setPhotoLayout} options={[{value:'overlay',label:'Overlay'},{value:'side',label:'Side by side'}]}/>}
      {pastPhoto&&presentPhoto&&photoLayout==='overlay'&&<CompareOverlay pastSrc={photoContentUrl(pastPhoto)} presentSrc={photoContentUrl(presentPhoto)} pastLabel={`Past ${angleLabel(angle)} physique from ${readableDate(pastRecord.date)}`} presentLabel={`Present ${angleLabel(angle)} physique from ${readableDate(presentRecord.date)}`}/>}
      <div className="compare-photos-grid" hidden={bothPhotos&&photoLayout==='overlay'}>
        {photoCard('Past',pastRecord,pastPhoto)}
        {photoCard('Present',presentRecord,presentPhoto)}
      </div>
    </div>}

    {(mode==='all'||mode==='measurements')&&<div className="compare-measurements-section">
      <div className="section-heading"><div><h3>Circumference & body composition</h3><p>Change from {readableDate(pastRecord.date)} to {readableDate(presentRecord.date)}.</p></div></div>
      {groups.length>0||known('bodyFatPercent')?<div className="compare-table-wrap">
        <table className="compare-table">
          <thead><tr><th scope="col">Measurement</th><th scope="col">Past ({readableDate(pastRecord.date)})</th><th scope="col">Present ({readableDate(presentRecord.date)})</th><th scope="col">Change</th></tr></thead>
          <tbody>
            {groups.map(([group,keys])=><Fragment key={group}>
              <tr className="compare-table-group-header"><th colSpan={4} scope="colgroup">{group}</th></tr>
              {keys.map(key=>row(key,measurementLabel(key),formatLength(pastRecord.measurements[key]),formatLength(presentRecord.measurements[key]),formatDelta(key)))}
            </Fragment>)}
            {known('bodyFatPercent')&&<>
              <tr className="compare-table-group-header"><th colSpan={4} scope="colgroup">Composition</th></tr>
              {row('bodyFatPercent','Body fat',formatBodyFat(pastRecord),formatBodyFat(presentRecord),bfDiff!=null?{value:bfDiff,text:change(bfDiff)+' pp'}:null)}
            </>}
          </tbody>
        </table>
      </div>
      :<p className="source">Neither record holds a measurement.</p>}
    </div>}
    </section>
  </>;
}
