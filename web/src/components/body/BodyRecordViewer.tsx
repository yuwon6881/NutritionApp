import type {BodyMeasurementKey,BodyRecord,PhysiqueAngle} from '../../types';
import {number,readableDate} from '../../lib/format';
import {displayWeight,weightLabel} from '../../lib/units';
import {allMeasurementKeys,angleLabel,angles,bodyFatMethods,circumferenceUnitFor,fromCentimetres,measurementGroups,measurementLabel,photoContentUrl,type CircumferenceUnit} from '../../lib/bodyMeasurements';
import {SegmentedControl} from '../ui/SegmentedControl';
import {PhotoFrame} from './PhotoFrame';
import {RecordNavigator} from './RecordNavigator';

const photoSrc=(record:BodyRecord|undefined,angle:PhysiqueAngle)=>{
  const photo=record?.photos.find(item=>item.angle===angle&&item.status==='complete');
  return photo?photoContentUrl(photo):undefined;
};

export interface BodyRecordViewerProps{
  records:BodyRecord[];
  index:number;
  angle:PhysiqueAngle;
  weightUnit:'kg'|'lb';
  onAngle:(angle:PhysiqueAngle)=>void;
  onOlder:()=>void;
  onNewer:()=>void;
  hasMore:boolean;
  busy:boolean;
  gallery?:boolean;
}

/** One Body record with its photo, measurements (compared with the next older record), and weight context. */
export function BodyRecordViewer({records,index,angle,weightUnit,onAngle,onOlder,onNewer,hasMore,busy,gallery=false}:BodyRecordViewerProps){
  const record=records[index];
  const unit=circumferenceUnitFor(weightUnit);
  const previous=records[index+1];
  if(!record)return null;
  const hasMeasurements=allMeasurementKeys.some(key=>record.measurements[key]!=null);
  const context=record.weightContext;
  const older=index+1<records.length||hasMore?onOlder:undefined;
  const newer=index>0?onNewer:undefined;
  const pending=record.photos.find(item=>item.angle===angle)?.status==='pending';
  const difference=(key:BodyMeasurementKey)=>{
    if(key==='bodyFatPercent'&&(record.bodyFatMethod??null)!==(previous?.bodyFatMethod??null))return null;
    const current=record.measurements[key];const older=previous?.measurements[key];
    return current==null||older==null?null:current-older;
  };
  const comparison=previous&&(!gallery||allMeasurementKeys.some(key=>difference(key)!=null))?`Changes since ${readableDate(previous.date)}`:null;
  const weightNote=gallery?null:!context||context.provenance==='legacy-unavailable'?'Weight snapshot unavailable':'Weight snapshot captured when saved';
  const headingNote=[weightNote,comparison].filter(Boolean).join(' · ');
  return <section className="panel body-viewer-panel" data-gallery={gallery||undefined}>
    <div className="section-heading"><div><h2>{readableDate(record.date)}</h2>{headingNote&&<p>{headingNote}</p>}</div></div>
    <div className="body-viewer-layout">
      <div className="body-viewer-photo-column">
        <SegmentedControl<PhysiqueAngle> className="photo-angle-selector" label="Photo angle" value={angle} onChange={onAngle} options={angles.map(value=>({value,label:angleLabel(value)}))}/>
        <PhotoFrame src={photoSrc(record,angle)} alt={angleLabel(angle)+' physique photo from '+readableDate(record.date)}
          emptyTitle={angleLabel(angle)} emptyText={pending?'Upload pending':'Not uploaded'}
          preloadSrc={photoSrc(records[index+1],angle)??photoSrc(records[index-1],angle)} onOlder={busy?undefined:older} onNewer={busy?undefined:newer}/>
        <RecordNavigator noun={gallery?'Set':'Record'} index={index} total={records.length} moreOlder={hasMore} date={readableDate(record.date)} busy={busy} onOlder={older} onNewer={newer}/>
      </div>
      <div className="body-measurement-summary">
        <div className="body-summary-heading"><h3>Measurements</h3>{(!gallery||measurementGroups.some(([,keys])=>keys.some(key=>record.measurements[key]!=null)))&&<span>{unit}</span>}</div>
        {gallery&&!hasMeasurements&&<p className="source">No measurements recorded for this photo set.</p>}
        {measurementGroups.map(([group,keys])=>{
          const displayed=gallery?keys.filter(key=>record.measurements[key]!=null):keys;
          return displayed.length>0&&<div className="body-measurement-group" key={group}><h4>{group}</h4>{displayed.map(key=><MeasurementLine key={key} label={measurementLabel(key)} value={record.measurements[key]} difference={difference(key)} unit={unit}/>)}</div>;
        })}
        {(!gallery||record.measurements.bodyFatPercent!=null)&&<div className="body-measurement-group"><h4>Composition</h4><MeasurementLine label="Body fat" value={record.measurements.bodyFatPercent} difference={difference('bodyFatPercent')} suffix="%" bodyFat/>
          {record.bodyFatMethod&&<p className="source">{bodyFatMethods[record.bodyFatMethod]}</p>}</div>}
        {(!gallery||context?.scaleKg!=null||context?.trendKg!=null)&&<div className="body-weight-context"><h4>Weight context</h4>
          <dl className="body-weight-readings">
            <WeightReading label="Scale" kg={context?.scaleKg??null} date={context?.scaleDate??null} recordDate={record.date} weightUnit={weightUnit}/>
            <WeightReading label="Trend" kg={context?.trendKg??null} date={context?.trendDate??null} recordDate={record.date} weightUnit={weightUnit}/>
          </dl>
        </div>}
      </div>
    </div>
  </section>;
}

/** A weight snapshot names its own date only when it was read on a different day from the record. */
function WeightReading({label,kg,date,recordDate,weightUnit}:{label:string;kg:number|null;date:string|null;recordDate:string;weightUnit:BodyRecordViewerProps['weightUnit']}){
  return <div className="body-weight-reading">
    <dt>{label}</dt>
    <dd><strong>{kg==null?'—':displayWeight(kg,weightUnit,1)}</strong>{kg!=null&&<span className="unit"> {weightLabel(weightUnit)}</span>}</dd>
    {kg!=null&&date&&date!==recordDate&&<dd className="body-weight-reading-date">From {readableDate(date)}</dd>}
  </div>;
}

function MeasurementLine({label,value,difference,suffix='',bodyFat=false,unit}:{label:string;value:number|null;difference:number|null;suffix?:string;bodyFat?:boolean;unit?:CircumferenceUnit}){
  // Stored centimetres are shown in the person's unit; body fat is a percentage and never converted.
  const shown=(cm:number)=>unit?fromCentimetres(cm,unit):cm;
  const delta=difference==null?'':(difference>0?'+':'')+number(shown(difference),1)+(bodyFat?' pp':'');
  return <div className="body-measurement-line"><span>{label}</span><span className="body-measurement-value">
    {delta&&<small className="body-measurement-difference">{delta}</small>}
    <strong>{value==null?'—':number(shown(value),1)+suffix}</strong>
  </span></div>;
}
