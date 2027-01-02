import {useEffect,useRef,useState} from 'react';
import {CheckCheck,Copy,MoreVertical,Plus,Trash2} from 'lucide-react';
import type {NutritionStore} from '../useNutritionStore';
import type {Entry} from '../types';
import {useHistoryWindow} from '../useHistoryWindow';
import {longDate,today} from '../lib/format';
import {shiftDate} from '../lib/energyBalance';
import {dayStatus} from '../lib/loggingDay';
import {moveEntry,showsDeviceOnlyToday,type TimelineView} from '../lib/foodDiary';
import {useOnlineStatus} from './ui/useOnlineStatus';
import {Button} from './ui/Button';
import {DatePicker} from './ui/DatePicker';
import {FoodTimeline} from './FoodTimeline';
import {SegmentedControl} from './ui/SegmentedControl';
import {unitsFor} from '../lib/units';
import {CardFeedback} from './ui/CardFeedback';
import {useFoodSelection} from '../lib/useFoodSelection';
import {useBackLayer} from '../lib/useBackLayer';
import {useEscapeToLeave} from '../lib/useEscapeToLeave';
import {useAfterLayersSettle} from '../lib/useAfterLayersSettle';
import {useFoodClipboard,createPasteMutations} from '../lib/useFoodClipboard';
import {useLingering} from './ui/useLingering';
import {FoodSelectionBar} from './FoodSelectionBar';
import {FoodWeekStrip} from './FoodWeekStrip';
import {FoodDaySummary} from './FoodDaySummary';
import {planForDate,targetsForDate} from '../lib/dailyTargets';
import {targetAwaitsCheckIn} from '../lib/checkIn';
import {useDaySwipe} from './useDaySwipe';
import {DiaryEmptyState} from './DiaryEmptyState';
import {FoodDaySkeleton} from './ui/Skeleton';
import { showUndo } from './ui/UndoToast';
import { UNDO_WINDOW_MS } from '../lib/heldMutations';
import { CopyFoodDialog, MoveFoodDialog } from './LazyFoodDialogs';
import { Modal } from './ui/Modal';
import { useDismissablePopover } from './ui/useDismissablePopover';
import {useAsyncAction} from './ui/useAsyncAction';

export function FoodDiary({store,date,setDate,onLog,onEdit,onCopyDay,checkInDue}:{store:NutritionStore;date:string;setDate:(date:string)=>void;onLog:(time?:string)=>void;onEdit:(entry:Entry)=>void;onCopyDay:(date:string,entries:Entry[],trigger:HTMLElement)=>void;checkInDue?:boolean}){
  const history=useHistoryWindow(store,date);
  const [error,setError]=useState('');
  const {run:runDecision,pending:savingDecision}=useAsyncAction();
  const [timelineView,setTimelineView]=useState<TimelineView>('data');
  const [bulkMoving,setBulkMoving]=useState<Entry[]|null>(null);
  const [bulkCopying,setBulkCopying]=useState<Entry[]|null>(null);
  const [selectionRestoreFocus,setSelectionRestoreFocus]=useState<HTMLElement|null>(null);
  const [isMenuOpen,setIsMenuOpen]=useState(false);
  const [confirmingClearDay,setConfirmingClearDay]=useState(false);
  // The menu's own Back entry has to leave history first, or its removal closes the question at once.
  const askToClearDay=useAfterLayersSettle<undefined>(()=>setConfirmingClearDay(true),{waitForExit:false});
  const menuAnchorRef=useRef<HTMLDivElement>(null);
  const menuRef=useRef<HTMLDivElement>(null);
  useDismissablePopover(isMenuOpen,[menuAnchorRef,menuRef],()=>setIsMenuOpen(false));

  const clipboard=useFoodClipboard();
  const copying=clipboard.count>0;
  const selection=useFoodSelection(copying);
  const isSelectionActive=selection.isSelecting||clipboard.count>0;
  const isSelectionLeaving=useLingering(isSelectionActive);
  const exitSelectionAndCopy=()=>{
    clipboard.clear();
    selection.exitSelection();
  };
  // Copied foods stand over the selection they came from, so Back gives that selection back before it leaves it.
  const backFromCopy=()=>{
    clipboard.clear();
    if(!entries.some(entry=>selection.isSelected(entry.id)))selection.exitSelection();
    else if(!selection.isSelecting)selection.enterSelection();
  };
  useBackLayer(copying,backFromCopy);
  useEscapeToLeave(copying,backFromCopy);
  // Leaving selection mode removes its Back guard; the edit dialog opens once that has settled.
  // Editing from selection opens the dialog first: the chosen card keeps its selected look until the
  // dialog covers it, so nothing is seen sliding back before the editor appears.
  const [heldSelectionId,setHeldSelectionId]=useState<string>();
  const heldTimer=useRef(0);
  useEffect(()=>()=>window.clearTimeout(heldTimer.current),[]);
  const editAfterSelection=useAfterLayersSettle<Entry>(entry=>{
    onEdit(entry);
    window.clearTimeout(heldTimer.current);
    heldTimer.current=window.setTimeout(()=>setHeldSelectionId(undefined),400);
  },{waitForExit:false});

  const current=today(store.state!.profile?.timeZone);
  const isCheckInDue=checkInDue??(store.state?.profile?targetAwaitsCheckIn(store.state,current,current):false);
  const online=useOnlineStatus();
  const currentUncached=showsDeviceOnlyToday({isToday:date===current,hasHistory:!!history.state,loading:history.loading,online});
  const state=history.state??(currentUncached?store.state:undefined);
  const entries=state?.entries.filter(e=>!e.deleted&&e.date===date)??[];
  const day=state?.days.find(d=>d.date===date);
  const count=entries.length;
  const total=entries.reduce((sum,e)=>sum+e.calories,0);
  const energyUnit=unitsFor(store.state?.settings).energy;
  const status=dayStatus(date,current,day&&!day.deleted?day.status:undefined,count>0);

  const act=async(action:()=>Promise<unknown>,rethrow=false)=>{setError('');try{await action();}catch(ex){setError((ex as Error).message);if(rethrow)throw ex;}};
  // The day after today can be opened to plan ahead; nothing further out can.
  const latest=shiftDate(current,1);
  const changeDate=(value:string)=>{if(value>='2000-01-01'&&value<=latest){setError('');selection.exitSelection();setDate(value);}};

  // Touch swipe between days; selection mode and the move/copy dialogs keep the touch to themselves.
  const swipe=useDaySwipe({enabled:!selection.isSelecting&&clipboard.count===0&&!bulkMoving&&!bulkCopying,date,canPrevious:date>'2000-01-01',canNext:date<latest,onNavigate:delta=>changeDate(shiftDate(date,delta))});

  const move=async(moving:Entry[],destinationDate:string,time?:string|null)=>{
    await act(async()=>{
      const operations=[];
      for(const entry of moving){
        const currentEntry=entries.find(e=>e.id===entry.id)??entry;
        const targetTime=time!==undefined?time:(currentEntry.time??null);
        const operation=moveEntry(currentEntry,targetTime,destinationDate);
        if(operation)operations.push(operation);
      }
      if(!operations.length)return;
      const ids=await store.mutateMany(operations,{holdMs:UNDO_WINDOW_MS});
      showUndo(operations.length===1?`Moved ${moving[0].name}`:`Moved ${operations.length} foods`,()=>store.undo(ids),undefined,()=>void store.releaseHeld(ids));
    },true);
  };

  // Deletion is immediate and undoable: the request waits out the undo window before it is sent.
  const removeEntries=async(removing:Entry[])=>{
    const ids:string[]=[];
    await act(async()=>{
      ids.push(...await store.mutateMany(removing.map(entry=>{
        const currentEntry=entries.find(e=>e.id===entry.id)??entry;
        return {kind:'entry' as const,recordId:currentEntry.id,expectedRevision:currentEntry.revision,delete:true,data:currentEntry,basedOn:currentEntry};
      }),{holdMs:UNDO_WINDOW_MS}));
    },true);
    showUndo(removing.length===1?`Deleted ${removing[0].name}`:`Deleted ${removing.length} foods`,()=>store.undo(ids),undefined,()=>void store.releaseHeld(ids));
  };
  const remove=(entry:Entry)=>removeEntries([entry]);

  const selectedEntries=entries.filter(e=>selection.isSelected(e.id));
  const selectedCalories=selectedEntries.reduce((sum,e)=>sum+e.calories,0);

  const pasteEntriesTo=async(items:Entry[],targetDate:string,targetTime?:string|null)=>{
    if(!items.length)return;
    await act(async()=>{
      const mutations=createPasteMutations(items,targetDate,targetTime);
      const ids=await store.mutateMany(mutations,{holdMs:UNDO_WINDOW_MS});
      showUndo(items.length===1?`Pasted ${items[0].name}`:`Pasted ${items.length} foods`,()=>store.undo(ids),undefined,()=>void store.releaseHeld(ids));
    },true);
    exitSelectionAndCopy();
    if(targetDate!==date){
      changeDate(targetDate);
    }
  };

  const handlePasteAtTime=async(time:string)=>{
    if(!clipboard.clipboard)return;
    await pasteEntriesTo(clipboard.clipboard.entries,date,time);
  };

  // Relative names for the days around today; any other date reads "Monday, Oct 5", never an ISO string.
  const dayTitle=date===current?'Today':date===shiftDate(current,-1)?'Yesterday':date===latest?'Tomorrow':longDate(date);
  return <div className="food-log-page">
    <header className="page-heading">
      <div><h1 data-page-heading tabIndex={-1}>Food Log</h1></div>
      <div className="page-heading-actions">
        {(selection.isSelecting||clipboard.count>0)&&(
          <Button
            variant="tertiary"
            aria-label="Done selecting"
            onClick={exitSelectionAndCopy}
          >
            <CheckCheck size={18}/>
            Done
          </Button>
        )}
        <div className="food-diary-menu-anchor" ref={menuAnchorRef}>
          <Button
            variant="secondary"
            size="icon"
            className="food-diary-menu-trigger"
            aria-label="Day options"
            aria-haspopup="menu"
            aria-expanded={isMenuOpen}
            onClick={()=>setIsMenuOpen(v=>!v)}
          >
            <MoreVertical size={20}/>
          </Button>
          {isMenuOpen&&<div className="food-diary-dropdown" role="menu" ref={menuRef}>
            <Button
              presentation="plain"
              className="food-diary-dropdown-item"
              role="menuitem"
              disabled={entries.length===0}
              onClick={e=>{setIsMenuOpen(false);onCopyDay(date,entries,e.currentTarget);}}
            >
              <Copy size={16} aria-hidden="true"/>
              <span>Copy day</span>
            </Button>
            <Button
              presentation="plain"
              className="food-diary-dropdown-item"
              role="menuitem"
              disabled={entries.length===0}
              onClick={()=>{setIsMenuOpen(false);clipboard.clear();selection.enterSelection();}}
            >
              <CheckCheck size={16} aria-hidden="true"/>
              <span>Bulk select</span>
            </Button>
            <Button
              presentation="plain"
              className="food-diary-dropdown-item food-diary-dropdown-item-danger"
              role="menuitem"
              disabled={entries.length===0}
              onClick={()=>{setIsMenuOpen(false);askToClearDay(undefined);}}
            >
              <Trash2 size={16} aria-hidden="true"/>
              <span>Clear day</span>
            </Button>
          </div>}
        </div>
        <Button className="heading-add" disabled={!state} onClick={()=>onLog()}><Plus size={18} aria-hidden="true"/>Log food</Button>
      </div>
    </header>
    <div className="food-day-swipe" {...swipe.bind}>
    <div className="food-diary-toolbar">
      <div className="food-date-navigation">
        <DatePicker label="Food date" value={date} min="2000-01-01" max={latest} onChange={changeDate}/>
        {date!==current&&<Button onClick={()=>changeDate(current)}>Today</Button>}
      </div>
      <FoodWeekStrip date={date} today={current} store={store} onChange={changeDate}/>
    </div>
    <div className="food-day-content" ref={swipe.contentRef}>
    {!store.error&&history.error&&<CardFeedback tone="warning" title={state?'Saved history shown.':'History unavailable'}
      message={currentUncached?`Only entries saved on this device are shown. ${history.error}`:history.error}
      action={{label:history.loading?'Reconnecting…':'Retry connection',onClick:history.retry,disabled:history.loading}}/>}
    {!store.error&&!history.error&&currentUncached&&<CardFeedback tone="info" message="Showing entries saved on this device. The rest load when you’re back online."/>}
    {!state&&history.error&&<DiaryEmptyState status="unavailable" unavailable/>}
    {!state&&!history.error&&<FoodDaySkeleton title={dayTitle}/>}
    {error&&<CardFeedback title="Diary action failed" message={error}/>}
    {state&&<>
      <FoodDaySummary
        title={dayTitle}
        statusText={status==='complete'?'Complete':status==='fasting'?'Fasting':status==='not_logged'?'Not logged':date===current?'Still logging':date===latest?'Planning ahead':'No food logged'}
        statusQuiet={date===current&&!['complete','fasting','not_logged'].includes(status)}
        entries={entries}
        day={day}
        count={count}
        fasting={status==='fasting'}
        total={total}
        targets={targetsForDate(planForDate(store.state!,date),date)}
        energyUnit={energyUnit}
        isPastDay={date<current}
        decision={status==='fasting'||status==='not_logged'?status:undefined}
        savingDecision={savingDecision}
        checkInDue={isCheckInDue}
        startsAtZero={date===current&&status!=='not_logged'&&!currentUncached}
        date={date}
        currentDate={current}
        onStatusChange={history.error?undefined:value=>{
          if(date>=current||count||value===status)return;
          void runDecision(()=>act(()=>store.mutate({kind:'day',recordId:day?.id??crypto.randomUUID(),expectedRevision:day?.revision??0,data:{date,status:value},delete:false})));
        }}
      />
      <div className="food-timeline-toolbar">
        <h2>Food timeline</h2>
        <SegmentedControl<TimelineView> quiet id="food-timeline-view" label="Food timeline hours" value={timelineView} onChange={setTimelineView} options={[{value:'data',label:<><span className="tab-label-full">Hours with data</span><span className="tab-label-short">Logged</span></>,ariaLabel:'Hours with data'},{value:'full',label:'Full day'}]}/>
      </div>
      {!entries.length&&timelineView==='data'&&<DiaryEmptyState status={status} offline={currentUncached} onLog={()=>onLog()}/>}
      {(isSelectionActive||isSelectionLeaving)&&<FoodSelectionBar
        selectedCount={selectedEntries.length}
        totalCount={entries.length}
        totalCalories={selectedCalories}
        copiedCount={clipboard.count}
        copiedCalories={clipboard.totalCalories}
        energyUnit={energyUnit}
        leaving={isSelectionLeaving}
        onSelectAll={()=>selection.selectAll(entries.map(e=>e.id))}
        onDeselectAll={selection.deselectAll}
        onEdit={()=>{
          if(selectedEntries.length===1){
            const target=selectedEntries[0];
            setHeldSelectionId(target.id);
            exitSelectionAndCopy();
            editAfterSelection(target);
          }
        }}
        onCopy={()=>{
          clipboard.copy(selectedEntries,date);
        }}
        onMove={trigger=>{
          setSelectionRestoreFocus(trigger);
          setBulkMoving(selectedEntries);
        }}
        onDelete={()=>{
          const deleting=selectedEntries;
          exitSelectionAndCopy();
          void removeEntries(deleting).catch(()=>{});
        }}
        onPaste={()=>{
          if(clipboard.clipboard){
            void pasteEntriesTo(clipboard.clipboard.entries,date).catch(()=>{});
          }
        }}
        onPasteToToday={()=>{
          if(clipboard.clipboard){
            void pasteEntriesTo(clipboard.clipboard.entries,current).catch(()=>{});
          }
        }}
        onPasteToTomorrow={()=>{
          if(clipboard.clipboard){
            void pasteEntriesTo(clipboard.clipboard.entries,shiftDate(current,1)).catch(()=>{});
          }
        }}
        onPasteDateAndTime={trigger=>{
          if(clipboard.clipboard){
            setSelectionRestoreFocus(trigger);
            setBulkCopying(clipboard.clipboard.entries);
          }
        }}
        onBackFromCopy={backFromCopy}
        onDone={exitSelectionAndCopy}
      />}
      <FoodTimeline
        store={store}
        date={date}
        currentDate={current}
        entries={entries}
        onEdit={onEdit}
        onMove={async(moving,destDate,destTime)=>{
          await move(moving,destDate,destTime);
          if(destDate!==date){
            changeDate(destDate);
          }
        }}
        showEmptySlots
        timelineView={timelineView}
        onAddAtTime={onLog}
        isSelecting={selection.isSelecting&&clipboard.count===0}
        heldSelectionId={heldSelectionId}
        selectedIds={selection.selectedIds}
        onToggleSelect={selection.toggle}
        onLongPressSelect={id=>{clipboard.clear();selection.enterSelection(id);}}
        clipboardCount={clipboard.count}
        onPasteAtTime={handlePasteAtTime}
      />
    </>}
    </div>
    </div>
    {bulkCopying&&bulkCopying[0]&&<CopyFoodDialog
      open
      onClose={()=>setBulkCopying(null)}
      entries={bulkCopying}
      currentDate={current}
      onCopy={pasteEntriesTo}
      restoreFocus={selectionRestoreFocus}
    />}
    {bulkMoving&&<MoveFoodDialog
      open={Boolean(bulkMoving)}
      onClose={()=>setBulkMoving(null)}
      entries={bulkMoving}
      currentDate={current}
      onMove={async(moving,destDate,destTime)=>{
        await move(moving,destDate,destTime);
        exitSelectionAndCopy();
        if(destDate!==date){
          changeDate(destDate);
        }
      }}
      restoreFocus={selectionRestoreFocus}
    />}
    {confirmingClearDay&&<Modal
      open={confirmingClearDay}
      onClose={()=>setConfirmingClearDay(false)}
      title="Clear day?"
      mark={<Trash2 size={21}/>}
      description={`Remove all ${entries.length} food ${entries.length===1?'entry':'entries'} logged for ${longDate(date)}?`}
      width="sm"
    >
      <div className="modal-actions">
        <Button variant="secondary" onClick={()=>setConfirmingClearDay(false)}>Cancel</Button>
        <Button variant="destructive" onClick={async()=>{
          setConfirmingClearDay(false);
          exitSelectionAndCopy();
          await removeEntries(entries);
        }}>Clear day</Button>
      </div>
    </Modal>}
  </div>;
}
