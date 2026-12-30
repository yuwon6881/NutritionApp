import {useCallback,useMemo,useRef,useEffect,useState} from 'react';
import {readableDate} from '../lib/format';
import {Plus} from 'lucide-react';
import type {NutritionStore} from '../useNutritionStore';
import type {Entry} from '../types';
import {timelineGroups,timelineSlots,moveAnnouncement,type TimelineView} from '../lib/foodDiary';
import {Button} from './ui/Button';
import {unitsFor} from '../lib/units';
import {FoodTimeCard} from './FoodTimeCard';
import {FoodTimeSummary} from './FoodTimeSummary';
import {useTimelineDrag} from './useTimelineDrag';
import {useTimelineSettle} from './useTimelineSettle';
import {useLingering} from './ui/useLingering';
import {useOnlineStatus} from './ui/useOnlineStatus';

export interface FoodTimelineProps {
  store:NutritionStore;
  date:string;
  currentDate:string;
  entries:Entry[];
  onEdit:(entry:Entry)=>void;
  onMove:(moving:Entry[],date:string,time:string|null|undefined)=>Promise<void>|void;
  showEmptySlots?:boolean;
  timelineView?:TimelineView;
  onAddAtTime?:(time:string)=>void;
  isSelecting?:boolean;
  /** Set while the editor opens from selection: every card holds its selection look and this one stays chosen. */
  heldSelectionId?:string;
  selectedIds?:Set<string>;
  onToggleSelect?:(id:string)=>void;
  onLongPressSelect?:(id:string)=>void;
  clipboardCount?:number;
  onPasteAtTime?:(time:string)=>void;
}

export function FoodTimeline({
  store,
  date,
  currentDate,
  entries,
  onEdit,
  onMove,
  showEmptySlots=false,
  timelineView='full',
  onAddAtTime,
  isSelecting=false,
  heldSelectionId,
  selectedIds,
  onToggleSelect,
  onLongPressSelect,
  clipboardCount=0,
  onPasteAtTime,
}:FoodTimelineProps){
  const [announcement,setAnnouncement]=useState('');
  const energyUnit=unitsFor(store.state?.settings).energy;
  // Checkboxes stay for their exit animation after selection ends, so the cards slide back.
  const lingering=useLingering(isSelecting);
  // Leaving for the editor, the cards stay as they are until the dialog is up, then drop the checkbox unseen.
  const checkboxesLeaving=lingering&&!heldSelectionId;

  const groups=showEmptySlots?timelineSlots(entries,0,23,timelineView):timelineGroups(entries);
  const list=useRef<HTMLOListElement>(null);
  useTimelineSettle(list,entries,`${date}|${showEmptySlots?timelineView:''}`);
  const previousTimes=useRef(new Map<string,string|null>());
  const [movedIds,setMovedIds]=useState<Set<string>>(()=>new Set());
  const previousIds=useRef<Set<string>|null>(null);
  const [addedIds,setAddedIds]=useState<Set<string>>(()=>new Set());

  useEffect(()=>{
    const changed=entries.filter(entry=>{
      const previous=previousTimes.current.get(entry.id);
      previousTimes.current.set(entry.id,entry.time??null);
      return previous!==undefined&&previous!==(entry.time??null);
    }).map(entry=>entry.id);
    if(changed.length&&changed.length<=8){
      setMovedIds(new Set(changed));
      const timer=window.setTimeout(()=>setMovedIds(new Set()),260);
      return()=>window.clearTimeout(timer);
    }
  },[entries]);

  useEffect(()=>{
    if(!previousIds.current){
      previousIds.current=new Set(entries.map(e=>e.id));
      return;
    }
    const newlyAdded=entries.filter(entry=>!previousIds.current!.has(entry.id)).map(e=>e.id);
    previousIds.current=new Set(entries.map(e=>e.id));
    if(!newlyAdded.length||newlyAdded.length>8)return;
    setAddedIds(new Set(newlyAdded));
    const timer=window.setTimeout(()=>setAddedIds(new Set()),350);
    return()=>window.clearTimeout(timer);
  },[entries]);

  const handleMove=async(moving:Entry[],destinationDate:string,time:string|null|undefined)=>{
    await onMove(moving,destinationDate,time);
    setAnnouncement(moveAnnouncement(moving.length,time??null));
  };

  const {draggingEntry,dropOverTime,bindDrag}=useTimelineDrag({
    enabled:!isSelecting,
    // A sitting's row is keyed by its first time; dropping a food back on its own row moves nothing.
    onDrop:(entry,targetTime)=>{
      if(groups.find(group=>group.time===targetTime)?.entries.some(item=>item.id===entry.id))return;
      void handleMove([entry],date,targetTime);
    },
    onHoldSelect:entry=>onLongPressSelect?.(entry.id),
  });

  // Stable card-level callbacks: the identity stays the same across renders so that
  // React.memo on FoodTimeCard can skip re-rendering cards whose own data hasn't changed.
  const onToggleSelectRef=useRef(onToggleSelect);
  onToggleSelectRef.current=onToggleSelect;
  const stableToggleSelect=useCallback((id:string)=>onToggleSelectRef.current?.(id),[]);
  const onEditRef=useRef(onEdit);
  onEditRef.current=onEdit;
  const queue=store.local?.queue;
  const pendingEntryIds=useMemo(()=>new Set((queue??[]).filter(op=>op.kind==='entry').map(op=>op.recordId)),[queue]);
  const online=useOnlineStatus();
  // Only the entry whose request is on the wire spins; other queued entries keep the still clock.
  const sendingId=online?store.sendingRecordId:undefined;
  const stableCardEdit=useCallback((item:Entry)=>onEditRef.current(item),[]);

  return <>
    {announcement&&<p role="status" className="sr-only">{announcement}</p>}
    <ol ref={list} className="food-timeline" aria-label={`Food timeline for ${readableDate(date)}`}>
      {groups.map(group=><li
        className="food-time-row"
        key={group.time}
        data-time-row={group.time}
        data-drop-over={dropOverTime===group.time?true:undefined}
        data-empty={group.entries.length===0?true:undefined}
      >
        <div className="food-time-label">
          <span className="food-time-label-main">{group.time?<time dateTime={`${date}T${group.time}`}>{group.label}</time>:group.label}</span>
          {group.endLabel&&<span className="food-time-label-end"><span className="sr-only">to </span><span aria-hidden="true">–</span>{group.endLabel}</span>}
          <div className="food-slot-actions">
            {group.entries.length>0&&group.time&&onAddAtTime&&<Button
              variant="tertiary"
              size="icon"
              className="food-slot-add"
              aria-label={`Add food at ${group.label}`}
              onClick={()=>onAddAtTime(group.time)}
            ><Plus size={16} strokeWidth={2.4} aria-hidden="true"/></Button>}
          </div>
        </div>
        {/* One food is its own total, so only two or more are summed. */}
        {group.entries.length>1&&<FoodTimeSummary entries={group.entries} energyUnit={energyUnit}/>}
        <div className={`food-time-cards ${group.entries.length===0?'food-time-cards-empty':''}`}>
          {group.entries.length===0&&(
            <div className="food-empty-slot-actions">
              {onAddAtTime&&<Button variant="tertiary" className="food-empty-slot-action" onClick={()=>onAddAtTime(group.time)}>
                Add food at {group.label}
              </Button>}
              {clipboardCount>0&&onPasteAtTime&&<Button variant="tertiary" className="food-empty-slot-paste" onClick={()=>onPasteAtTime(group.time)}>
                Paste {clipboardCount} {clipboardCount===1?'food':'foods'} at {group.label}
              </Button>}
            </div>
          )}
          {group.entries.map(entry=>{
            const dragProps=bindDrag(entry);
            return <FoodTimeCard
              key={entry.id}
              entry={entry}
              energyUnit={energyUnit}
              isSelecting={isSelecting}
              checkboxLeaving={checkboxesLeaving}
              selectionHeld={Boolean(heldSelectionId)}
              isSelected={Boolean(selectedIds?.has(entry.id))||entry.id===heldSelectionId}
              isMoved={movedIds.has(entry.id)}
              isAdded={addedIds.has(entry.id)}
              isPendingSync={pendingEntryIds.has(entry.id)}
              isSending={sendingId===entry.id}
              onEdit={stableCardEdit}
              onToggleSelect={stableToggleSelect}
              dragProps={dragProps}
            />;
          })}
        </div>
      </li>)}
    </ol>
  </>;
}
