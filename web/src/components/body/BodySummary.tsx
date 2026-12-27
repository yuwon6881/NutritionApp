import type {ReactNode} from 'react';
import {Camera,Check,ChevronRight,Plus} from 'lucide-react';
import type {BodyRecord} from '../../types';
import {angleLabel,angles,allMeasurementKeys} from '../../lib/bodyMeasurements';
import {latestFigures,type LatestFigure} from '../../lib/bodyHighlights';
import {sparkline} from '../../lib/dashboardGlance';
import {inThisYear,readableDate,shortDate} from '../../lib/format';
import {Button} from '../ui/Button';
import {CardFeedback} from '../ui/CardFeedback';
import {EmptyState} from '../ui/EmptyState';
import {LineOutline,SkeletonLine} from '../ui/Skeleton';
import {Sparkline} from '../ui/Sparkline';
import {useArrived} from '../ui/useArrived';

/** The figures that lead the card; the rest are a list under them. */
const LEADING=3;
/** The least a line spans, in the figure's own unit, so a steady measurement looks steady. */
const MIN_SPAN=1;
/** A date with its year only when that is not this one. */
const plainDate=(date:string)=>inThisYear(date)?shortDate(date):readableDate(date);
const plural=(count:number,noun:string)=>`${count} ${noun}${count===1?'':'s'}`;

type CardState={records:BodyRecord[];loaded:boolean;error:string;onRetry:()=>void};

function Card({name,title,action,foot,busy,children}:{name:string;title:string;action:ReactNode;foot:ReactNode;busy:boolean;children:ReactNode}){
  const arrived=useArrived(busy);
  return <section className={`panel dashboard-wide-card body-summary body-${name}`} data-arrived={arrived} aria-labelledby={`body-${name}-title`} aria-busy={busy||undefined}>
    <div className="dashboard-card-head"><h2 id={`body-${name}-title`} className="dashboard-card-title">{title}</h2>{action}</div>
    {children}
    {foot&&<footer className="body-summary-foot">{foot}</footer>}
  </section>;
}

function LeadingFigure({figure}:{figure:LatestFigure}){
  const {label,value,unit,change,since,readings}=figure;
  return <div className="body-figure">
    <dt>{label}</dt>
    <dd><strong>{value}{unit==='%'&&'%'}</strong>{unit!=='%'&&<> <span className="unit">{unit}</span></>}</dd>
    <dd className="body-figure-change">{change&&since?<>{change} <span>since {shortDate(since).replace(' ','\u00a0')}</span></>:<span>{plainDate(figure.date)}</span>}</dd>
    <dd className="body-figure-line"><Sparkline points={sparkline(readings,MIN_SPAN)}/></dd>
  </div>;
}

/** The leading figures while they load: the same lines, holding the same height. */
const FigureOutlines=()=><dl className="body-figures" aria-hidden="true">{[0,1,2].map(index=><div key={index} className="body-figure">
  <dt><SkeletonLine width={56}/></dt>
  <dd><strong><SkeletonLine width={72} height={20}/></strong></dd>
  <dd className="body-figure-change"><SkeletonLine width={52}/> <span>&nbsp;</span></dd>
  <dd className="body-figure-line"><span className="sparkline"><LineOutline/></span></dd>
</div>)}</dl>;

/** What is measured now, how each figure has moved, and the way to the records behind it. */
export function MeasurementsCard({records,loaded,error,onRetry,weightUnit,onAdd,onHistory}:CardState&{weightUnit:'kg'|'lb';onAdd:(trigger:HTMLElement)=>void;onHistory:()=>void}){
  const figures=latestFigures(records,weightUnit,allMeasurementKeys.length);
  const rest=figures.slice(LEADING);
  const empty=loaded&&!records.length;
  const add=(variant:'primary'|'tertiary')=><Button variant={variant} className={variant==='tertiary'?'dashboard-inline-action':undefined} aria-label="Add body record" onClick={event=>onAdd(event.currentTarget)}><Plus size={16} aria-hidden="true"/>Add record</Button>;
  const count=records[0]?allMeasurementKeys.filter(key=>records[0].measurements[key]!=null).length:0;
  return <Card name="measurements" title="Measurements" busy={!loaded&&!error} action={!empty&&add('tertiary')} foot={!empty&&<>
    <p>{!loaded?!error&&<SkeletonLine width={150}/>:`Latest ${plainDate(records[0].date)} · ${plural(count,'measurement')}`}</p>
    <Button variant="secondary" aria-label="Open history" onClick={onHistory}>History<ChevronRight size={16} aria-hidden="true"/></Button>
  </>}>
    {empty?<EmptyState plot="line" title="No measurements yet" description="Each new record shows what changed." action={add('primary')}/>
      :!loaded?error?<CardFeedback title="Records could not load" message={error} action={{label:'Try again',onClick:onRetry}}/>
        :<><p className="sr-only" role="status">Checking your records…</p><FigureOutlines/></>
      :figures.length>0&&<>
        <dl className="body-figures">{figures.slice(0,LEADING).map(figure=><LeadingFigure key={figure.key} figure={figure}/>)}</dl>
        {rest.length>0&&<dl className="body-more">{rest.map(({key,label,value,unit,change})=><div key={key}>
          <dt>{label}</dt>
          <dd>{change&&<small>{change}</small>}<strong>{value}{unit==='%'?'%':''}</strong>{unit!=='%'&&<> <span className="unit">{unit}</span></>}</dd>
        </div>)}</dl>}
      </>}
  </Card>;
}

/** Which views the newest photo set holds. The photos themselves stay in the gallery until asked for. */
export function PhotosCard({records:sets,loaded,error,onRetry,hasMore,onAdd,onGallery}:CardState&{hasMore:boolean;onAdd:(trigger:HTMLElement)=>void;onGallery:()=>void}){
  const empty=loaded&&!sets.length;
  const latest=sets[0];
  const views=latest?angles.filter(angle=>latest.photos.some(photo=>photo.angle===angle&&photo.status==='complete')):[];
  const add=(variant:'primary'|'tertiary')=><Button variant={variant} className={variant==='tertiary'?'dashboard-inline-action':undefined} aria-label="Add photo set" onClick={event=>onAdd(event.currentTarget)}><Plus size={16} aria-hidden="true"/>Add photo</Button>;
  return <Card name="photos" title="Photos" busy={!loaded&&!error} action={!empty&&add('tertiary')} foot={!empty&&<>
    <p>{!loaded?!error&&<SkeletonLine width={120}/>:`${sets.length}${hasMore?'+':''} ${sets.length===1&&!hasMore?'set':'sets'} on file`}</p>
    <Button variant="secondary" aria-label="Open gallery" onClick={onGallery}>Gallery<ChevronRight size={16} aria-hidden="true"/></Button>
  </>}>
    {empty?<EmptyState title="No photos yet" description="Photos stay private to you." action={add('primary')}/>
      :!loaded?error?<CardFeedback title="Photos could not load" message={error} action={{label:'Try again',onClick:onRetry}}/>
        :<><p className="sr-only" role="status">Checking your photos…</p>
          <p className="body-photos-latest" aria-hidden="true"><SkeletonLine width={132}/></p>
          <ul className="body-views" aria-hidden="true">{angles.map(angle=><li key={angle}><span className="body-view-mark"/>{angleLabel(angle)}<small><SkeletonLine width={52}/></small></li>)}</ul></>
      :latest&&<>
        <p className="body-photos-latest">Latest set <strong>{plainDate(latest.date)}</strong></p>
        <ul className="body-views">{angles.map(angle=>{
          const known=views.includes(angle);
          return <li key={angle} data-known={known||undefined}>
            <span className="body-view-mark" aria-hidden="true">{known?<Check size={15} strokeWidth={2.75}/>:<Camera size={14}/>}</span>
            {angleLabel(angle)}<small>{known?'On file':'Not uploaded'}</small>
          </li>;
        })}</ul>
      </>}
  </Card>;
}
