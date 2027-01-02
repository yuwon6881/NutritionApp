import {useEffect,useRef,useState} from 'react';
import {ArrowLeftRight,Images,Pencil,Plus} from 'lucide-react';
import type {NutritionStore} from '../useNutritionStore';
import type {BodyRecord,PhysiqueAngle} from '../types';
import {backCoordinator} from '../lib/appHistory';
import {allMeasurementKeys,angles,clampIndex} from '../lib/bodyMeasurements';
import {Button} from './ui/Button';
import {EmptyState} from './ui/EmptyState';
import {unitsFor} from '../lib/units';
import {CardFeedback} from './ui/CardFeedback';
import {MotionPanel} from './ui/Motion';
import {PageTitle} from './ui/PageBack';
import {BodyCompare,BodyCompareSkeleton} from './BodyCompare';
import {BodyRecordDialog} from './BodyRecordDialog';
import {MeasurementsCard,PhotosCard} from './body/BodySummary';
import {BodyRecordViewer} from './body/BodyRecordViewer';
import {BodyDraftNotice,BodyHistoryRow,BodyListSkeleton,PhotoDraftNotice,PhotoSetRow,sendingDrafts} from './body/BodyListRows';
import {useBodyPages} from './body/useBodyPages';
import './body/body.css';

function selectionIndex(records:BodyRecord[],selection:{id:string;index:number}){
  const match=records.findIndex(record=>record.id===selection.id);
  return match<0?clampIndex(selection.index,records.length):match;
}

const firstPhotoAngle=(record:BodyRecord)=>angles.find(angle=>record.photos.some(photo=>photo.angle===angle&&photo.status==='complete'))??'front';
const measurementTotal=(record:BodyRecord)=>allMeasurementKeys.filter(key=>record.measurements[key]!=null).length;

type BodyView='home'|'history'|'body-viewer'|'gallery'|'viewer'|'compare';

// Where Back goes from each inner view; the first view leaves the page instead.
const PARENT_VIEW:Partial<Record<BodyView,BodyView>>={history:'home',gallery:'home','body-viewer':'history',viewer:'gallery'};

/** How far in each view is, so the way in comes from the right and the way back from the left. */
const DEPTH:Record<BodyView,number>={home:0,history:1,gallery:1,'body-viewer':2,viewer:2,compare:3};

const EditRecord=({disabled=false,onClick}:{disabled?:boolean;onClick:(trigger:HTMLElement)=>void})=>
  <Button variant="secondary" aria-label="Edit record" disabled={disabled} onClick={event=>onClick(event.currentTarget)}><Pencil size={16} aria-hidden="true"/><span className="tab-label-full">Edit record</span></Button>;

/** The Body page: the latest measurements and photos, with the way to the history, the gallery and Compare. */
export function PhysiquePhotos({store,onExit}:{store:NutritionStore;onExit:()=>void}){
  const [{page,direction},setView]=useState<{page:BodyView;direction:1|-1}>({page:'home',direction:1});
  const setPage=(next:BodyView)=>setView(now=>({page:next,direction:DEPTH[next]<DEPTH[now.page]?-1:1}));
  // Compare opens from the summary, the history or one record, and returns to the list it came from.
  const [comparedFrom,setComparedFrom]=useState<'home'|'history'>('home');
  const parentView=page==='compare'?comparedFrom:PARENT_VIEW[page];
  const history=useBodyPages(page!=='gallery'&&page!=='viewer',store.state!.id);
  const gallery=useBodyPages(page==='home'||page==='gallery'||page==='viewer',store.state!.id,true);
  const {records:bodyRecords,hasMore:bodyHasMore,loaded:bodyLoaded,error:bodyError,loading:bodyLoading,load:loadBodyPage}=history;
  const {records:sets,hasMore,loaded,error,loading:photoLoading,load:loadPage}=gallery;
  const [editor,setEditor]=useState<{record?:BodyRecord;photoSet:boolean;trigger?:HTMLElement}>();
  const [editorOpen,setEditorOpen]=useState(false);
  const [bodySelection,setBodySelection]=useState({id:'',index:0});
  const [bodyViewerAngle,setBodyViewerAngle]=useState<PhysiqueAngle>('front');
  const [photoSelection,setPhotoSelection]=useState({id:'',index:0});
  const [viewerAngle,setViewerAngle]=useState<PhysiqueAngle>('front');
  const galleryScroll=useRef<number>(undefined);
  const historyScroll=useRef<number>(undefined);

  // The title takes the focus whenever another view opens, as it does on every page: what was pressed is gone by then.
  const shown=useRef(page);
  useEffect(()=>{
    if(shown.current===page)return;
    shown.current=page;
    document.querySelector<HTMLElement>('[data-page-heading]')?.focus({preventScroll:true});
  },[page]);

  useEffect(()=>{
    const top=page==='gallery'?galleryScroll.current:page==='history'?historyScroll.current:0;
    if(top==null)return;
    const frame=window.requestAnimationFrame(()=>window.scrollTo({top,behavior:'instant'}));
    return()=>window.cancelAnimationFrame(frame);
  },[page]);

  useEffect(()=>{
    if(page==='compare'&&bodyLoaded&&bodyHasMore&&!bodyLoading&&!bodyError)void loadBodyPage(false,100);
  },[page,bodyLoaded,bodyHasMore,bodyLoading,bodyError,loadBodyPage]);

  // Hardware and browser Back step out of an inner view before leaving the page.
  const parentRef=useRef(parentView);
  parentRef.current=parentView;
  const inInnerView=Boolean(parentView);
  useEffect(()=>{
    if(!inInnerView)return;
    return backCoordinator().register(()=>{if(parentRef.current)setPage(parentRef.current);});
  },[inInnerView]);

  const bodyIndex=selectionIndex(bodyRecords,bodySelection);
  const viewerIndex=selectionIndex(sets,photoSelection);
  const setBodyIndex=(index:number)=>setBodySelection({id:bodyRecords[index]?.id??'',index});
  const setPhotoIndex=(index:number)=>setPhotoSelection({id:sets[index]?.id??'',index});
  const openEditor=(record:BodyRecord|undefined,photoSet:boolean,trigger?:HTMLElement)=>{
    setEditor({record,photoSet,trigger});setEditorOpen(true);
  };
  const openBodyEditor=(record:BodyRecord|undefined,trigger?:HTMLElement)=>openEditor(record,false,trigger);
  const openUpload=(record:BodyRecord|undefined,trigger:HTMLElement)=>openEditor(record,true,trigger);
  const openViewer=(index=0,angle?:PhysiqueAngle)=>{
    if(!sets.length)return;
    galleryScroll.current=window.scrollY;
    setPhotoIndex(index);
    setViewerAngle(angle??firstPhotoAngle(sets[index]));
    setPage('viewer');
  };
  const goOlder=async(photoSet:boolean)=>{
    const items=photoSet?sets:bodyRecords;
    const index=photoSet?viewerIndex:bodyIndex;
    const select=photoSet?setPhotoSelection:setBodySelection;
    const next=items[index+1];
    if(next){select({id:next.id,index:index+1});return;}
    const list=photoSet?gallery:history;
    if(!list.hasMore||list.loading)return;
    const incoming=await list.load();
    const older=incoming.find(record=>!items.some(item=>item.id===record.id));
    if(older)select({id:older.id,index:index+1});
  };
  const openBodyViewer=(index:number)=>{
    historyScroll.current=window.scrollY;setBodyIndex(index);setBodyViewerAngle(firstPhotoAngle(bodyRecords[index]));setPage('body-viewer');
  };
  const openCompare=(index=0)=>{
    if(page==='history')historyScroll.current=window.scrollY;
    setComparedFrom(page==='home'?'home':'history');
    setBodyIndex(index);setPage('compare');
  };

  const drafts=store.local?.photoDrafts??[];
  const bodyDrafts=store.local?.bodyDrafts??[];
  const previousRecord=editor?.photoSet?undefined:editor?.record
    ?bodyRecords.find(item=>item.id!==editor.record!.id&&item.date<editor.record!.date)??bodyRecords[bodyRecords.findIndex(item=>item.id===editor.record!.id)+1]
    :bodyRecords.find(item=>measurementTotal(item)>0);
  const weightUnit=unitsFor(store.state!.settings).weight;
  const retained=drafts.length+bodyDrafts.length;

  let view: React.ReactNode;
  const leaveCompare=()=>setPage(comparedFrom);
  const compareBack=comparedFrom==='history'?'Back to Body history':'Back to Body';
  if(page==='compare'){
    view=<>
      {!bodyLoaded&&!bodyRecords.length?!bodyError&&<BodyCompareSkeleton backLabel={compareBack} onBack={leaveCompare}/>:<BodyCompare backLabel={compareBack} records={bodyRecords} initialPresentIndex={bodyIndex===bodyRecords.length-1?0:bodyIndex} initialPastIndex={bodyRecords.length-1} weightUnit={weightUnit} onBack={leaveCompare} onEditRecord={rec=>openBodyEditor(rec)}/>}
      {bodyError&&<CardFeedback title="Some records could not be loaded" message={bodyError} action={{label:'Retry history',onClick:()=>void loadBodyPage(true),disabled:bodyLoading}}/>}
    </>;
  }else if(page==='history'){
    view=<>
      <header className="page-heading photo-view-heading detail-heading"><PageTitle back="Back to Body" onBack={()=>setPage('home')}><h1 data-page-heading tabIndex={-1}>Body history</h1></PageTitle>{(bodyRecords.length>0||!bodyLoaded||bodyError)&&<Button className="heading-add" aria-label="Add body record" onClick={event=>openBodyEditor(undefined,event.currentTarget)}><Plus size={18} aria-hidden="true"/><span>Add<span className="tab-label-full"> body record</span></span></Button>}</header>
      {bodyError&&<CardFeedback title="Body history unavailable" message={bodyError} action={{label:'Retry history',onClick:()=>void loadBodyPage(true),disabled:bodyLoading}}/>}
      <section className="panel body-history-panel">
        <div className="section-heading"><div><h2>Records</h2></div>{bodyRecords.length>1&&<Button variant="secondary" onClick={()=>openCompare(0)}><ArrowLeftRight size={16} aria-hidden="true"/>Compare</Button>}</div>
        {!bodyRecords.length&&!bodyError&&(bodyLoaded?<EmptyState size="card" title="No body records yet" description="Track measurements, body fat and photos over time." action={<Button variant="secondary" onClick={event=>openBodyEditor(undefined,event.currentTarget)}>Add body record</Button>}/>:<BodyListSkeleton kind="history" label="Loading Body history…"/>)}
        <div className="body-history-list">{bodyRecords.map((record,index)=><BodyHistoryRow key={record.id} record={record} weightUnit={weightUnit} onOpen={()=>openBodyViewer(index)} onEdit={trigger=>openBodyEditor(record,trigger)}/>)}</div>
        {bodyHasMore&&<div className="modal-actions"><Button variant="secondary" disabled={bodyLoading} onClick={()=>void loadBodyPage(false)}>{bodyLoading?'Loading…':'Load more'}</Button></div>}
      </section>
      {bodyDrafts.map(draft=><BodyDraftNotice key={draft.mutationId} draft={draft} store={store}/>)}
    </>;
  }else if(page==='body-viewer'){
    const current=bodyRecords[bodyIndex];
    view=<>
      <header className="page-heading photo-view-heading detail-heading"><PageTitle back="Back to Body history" onBack={()=>setPage('history')}><h1 data-page-heading tabIndex={-1}>Body record</h1></PageTitle><div className="record-actions"><Button variant="secondary" aria-label="Compare" disabled={bodyRecords.length<2} onClick={()=>openCompare(bodyIndex)}><ArrowLeftRight size={16} aria-hidden="true"/><span className="tab-label-full">Compare</span></Button><EditRecord disabled={!current} onClick={trigger=>openBodyEditor(current,trigger)}/></div></header>
      {bodyError&&<CardFeedback title="Body history unavailable" message={bodyError} action={{label:'Retry history',onClick:()=>void loadBodyPage(true),disabled:bodyLoading}}/>}
      {current?<BodyRecordViewer records={bodyRecords} index={bodyIndex} angle={bodyViewerAngle} weightUnit={weightUnit} onAngle={setBodyViewerAngle} onNewer={()=>setBodyIndex(bodyIndex-1)} onOlder={()=>void goOlder(false)} hasMore={bodyHasMore} busy={bodyLoading}/>:<EmptyState size="card" title="No body records yet" description="Track measurements, body fat and photos over time."/>}
      {bodyDrafts.filter(draft=>draft.id===current?.id).map(draft=><BodyDraftNotice key={draft.mutationId} draft={draft} store={store}/>)}
    </>;
  }else if(page==='gallery'){
    view=<>
      <header className="page-heading photo-view-heading detail-heading"><PageTitle back="Back to Body" onBack={()=>setPage('home')}><h1 data-page-heading tabIndex={-1}>Gallery</h1></PageTitle>{(sets.length>0||!loaded||error)&&<Button className="heading-add" aria-label="Add photo set" onClick={event=>openUpload(undefined,event.currentTarget)}><Plus size={18} aria-hidden="true"/><span>Add<span className="tab-label-full"> photo set</span></span></Button>}</header>
      {error&&<CardFeedback title="Photo gallery unavailable" message={error} action={{label:'Retry gallery',onClick:()=>void loadPage(true),disabled:photoLoading}}/>}
      <section className="panel physique-gallery-panel">
        <div className="section-heading"><div><h2>Photo sets</h2></div>{sets.length>0&&<Button variant="secondary" aria-label="Step through sets" onClick={()=>openViewer()}><Images size={16} aria-hidden="true"/><span className="tab-label-full">Step through sets</span><span className="tab-label-short">Step through</span></Button>}</div>
        {!sets.length&&!error&&(loaded?<EmptyState size="card" title="No photo sets yet" description="Photos stay private to you." action={<Button variant="secondary" onClick={event=>openUpload(undefined,event.currentTarget)}>Add photo set</Button>}/>:<BodyListSkeleton kind="gallery" label="Loading gallery…"/>)}
        <div className="photo-gallery-list">{sets.map((set,index)=><PhotoSetRow key={set.id} set={set} onEdit={openUpload} onOpen={angle=>openViewer(index,angle)}/>)}</div>
        {hasMore&&<div className="modal-actions"><Button variant="secondary" disabled={photoLoading} onClick={()=>void loadPage(false)}>{photoLoading?'Loading…':'Load more'}</Button></div>}
      </section>
      {bodyDrafts.filter(draft=>draft.photoSet||sets.some(set=>set.id===draft.id)).map(draft=><BodyDraftNotice key={draft.mutationId} draft={draft} store={store}/>)}
      {drafts.map(draft=><PhotoDraftNotice key={draft.versionId??draft.id} draft={draft} store={store}/>)}
    </>;
  }else if(page==='viewer'){
    view=<>
      <header className="page-heading photo-view-heading detail-heading"><PageTitle back="Back to Gallery" onBack={()=>setPage('gallery')}><h1 data-page-heading tabIndex={-1}>Photo sets</h1></PageTitle>{sets[viewerIndex]&&<EditRecord onClick={trigger=>openBodyEditor(sets[viewerIndex],trigger)}/>}</header>
      {error&&<CardFeedback title="Photo gallery unavailable" message={error} action={{label:'Retry gallery',onClick:()=>void loadPage(true),disabled:photoLoading}}/>}
      {sets.length?<BodyRecordViewer gallery records={sets} index={viewerIndex} angle={viewerAngle} weightUnit={weightUnit} hasMore={hasMore} busy={photoLoading} onAngle={setViewerAngle} onOlder={()=>void goOlder(true)} onNewer={()=>setPhotoIndex(viewerIndex-1)}/>:<EmptyState size="card" title="No photo sets yet" description="Add a photo set from the gallery."/>}
      {bodyDrafts.filter(draft=>draft.id===sets[viewerIndex]?.id).map(draft=><BodyDraftNotice key={draft.mutationId} draft={draft} store={store}/>)}
    </>;
  }else{
    view=<>
      <header className="page-heading photo-view-heading detail-heading">
        <PageTitle back="Back to Dashboard" onBack={onExit}><h1 data-page-heading tabIndex={-1}>Body</h1></PageTitle>
        {bodyRecords.length>1&&<Button variant="secondary" onClick={()=>openCompare()}><ArrowLeftRight size={16} aria-hidden="true"/><span className="tab-label-full">Compare past & present</span><span className="tab-label-short">Compare</span></Button>}
      </header>
      <div className="dashboard-cards physique-photo-home">
        <MeasurementsCard records={bodyRecords} loaded={bodyLoaded} error={bodyError} onRetry={()=>void loadBodyPage(true)} weightUnit={weightUnit} onAdd={trigger=>openBodyEditor(undefined,trigger)} onHistory={()=>setPage('history')}/>
        <PhotosCard records={sets} loaded={loaded} error={error} onRetry={()=>void loadPage(true)} hasMore={hasMore} onAdd={trigger=>openUpload(undefined,trigger)} onGallery={()=>setPage('gallery')}/>
      </div>
      {retained>0&&!sendingDrafts(store)&&<p className="source body-hub-status">{retained} {retained===1?'change':'changes'} waiting to sync.</p>}
      {drafts.map(draft=><PhotoDraftNotice key={draft.versionId??draft.id} draft={draft} store={store}/>)}
      {bodyDrafts.map(draft=><BodyDraftNotice key={draft.mutationId} draft={draft} store={store}/>)}
    </>;
  }

  return <>
    <MotionPanel motionKey={page} direction={direction}>
      {view}
    </MotionPanel>
    <BodyRecordDialog open={editorOpen} record={editor?.record} previousRecord={previousRecord} photoSet={editor?.photoSet} store={store} restoreFocus={editor?.trigger} onClose={()=>setEditorOpen(false)}/>
  </>;
}
