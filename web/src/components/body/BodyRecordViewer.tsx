import type {BodyMeasurementKey,BodyRecord,PhysiqueAngle} from '../../types';
import {number,readableDate} from '../../lib/format';
import {displayWeight,weightLabel} from '../../lib/units';
import {angleLabel,angles,bodyFatMethods,circumferenceUnitFor,fromCentimetres,measurementGroups,measurementLabel,photoContentUrl,type CircumferenceUnit} from '../../lib/bodyMeasurements';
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
}

/** One Body record with its photo, measurements (compared with the next older record), and weight context. */
export function BodyRecordViewer({records,index,angle,weightUnit,onAngle,onOlder,onNewer,hasMore,busy}:BodyRecordViewerProps){
  const record=records[index];
  const unit=circumferenceUnitFor(weightUnit);
  const previous=records[index+1];
  if(!record)return null;
  const older=index+1<records.length||hasMore?onOlder:undefined;
  const newer=index>0?onNewer:undefined;
  const pending=record.photos.find(item=>item.angle===angle)?.status==='pending';
  const difference=(key:BodyMeasurementKey)=>{
    const current=record.measurements[key];const older=previous?.measurements[key];
    return current==null||older==null?null:current-older;
  };
  return <section className="panel body-viewer-panel">
    <div className="section-heading"><div><h2>{readableDate(record.date)}</h2><p>{record.weightContext.provenance==='legacy-unavailable'?'Weight snapshot unavailable':'Weight snapshot captured when saved'}{previous?' · Changes since '+readableDate(previous.date):''}</p></div></div>
    <div className="body-viewer-layout">
      <div className="body-viewer-photo-column">
        <SegmentedControl<PhysiqueAngle> className="photo-angle-selector" label="Photo angle" value={angle} onChange={onAngle} options={angles.map(value=>({value,label:angleLabel(value)}))}/>
        <PhotoFrame src={photoSrc(record,angle)} alt={angleLabel(angle)+' physique photo from '+readableDate(record.date)}
          emptyTitle={angleLabel(angle)} emptyText={pending?'Upload pending':'Not uploaded'}
          preloadSrc={photoSrc(records[index+1],angle)??photoSrc(records[index-1],angle)} onOlder={busy?undefined:older} onNewer={busy?undefined:newer}/>
        <RecordNavigator noun="Record" index={index} total={records.length} moreOlder={hasMore} date={readableDate(record.date)} busy={busy} onOlder={older} onNewer={newer}/>
      </div>
      <div className="body-measurement-summary">
        <div className="body-summary-heading"><h3>Measurements</h3><span>{unit}</span></div>
        {measurementGroups.map(([group,keys])=><div className="body-measurement-group" key={group}><h4>{group}</h4>{keys.map(key=><MeasurementLine key={key} label={measurementLabel(key)} value={record.measurements[key]} difference={difference(key)} unit={unit}/>)}</div>)}
        <div className="body-measurement-group"><h4>Composition</h4><MeasurementLine label="Body fat" value={record.measurements.bodyFatPercent} difference={(record.bodyFatMethod??null)===(previous?.bodyFatMethod??null)?difference('bodyFatPercent'):null} suffix="%" bodyFat/>
          {record.bodyFatMethod&&<p className="source">{bodyFatMethods[record.bodyFatMethod]}</p>}</div>
        <div className="body-weight-context"><h4>Weight context</h4>
          <p>Scale {record.weightContext.scaleKg==null?'—':displayWeight(record.weightContext.scaleKg,weightUnit,1)+' '+weightLabel(weightUnit)}{record.weightContext.scaleDate?' · '+record.weightContext.scaleDate:''}</p>
          <p>Trend {record.weightContext.trendKg==null?'—':displayWeight(record.weightContext.trendKg,weightUnit,1)+' '+weightLabel(weightUnit)}{record.weightContext.trendDate?' · '+record.weightContext.trendDate:''}</p>
        </div>
      </div>
    </div>
  </section>;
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
