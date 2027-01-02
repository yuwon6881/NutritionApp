import {useState,useCallback} from 'react';
import {useBackLayer} from './useBackLayer';
import {useEscapeToLeave} from './useEscapeToLeave';

export interface FoodSelectionState {
  selectedIds:Set<string>;
  isSelecting:boolean;
  enterSelection:(initialId?:string)=>void;
  exitSelection:()=>void;
  toggle:(id:string)=>void;
  select:(id:string)=>void;
  selectAll:(ids:string[])=>void;
  deselectAll:()=>void;
  isSelected:(id:string)=>boolean;
}

/** `covered` while another mode stands over the selection, such as its copied foods: Escape belongs to that one first. */
export function useFoodSelection(covered=false):FoodSelectionState{
  const [selectedIds,setSelectedIds]=useState<Set<string>>(()=>new Set());
  const [isSelecting,setIsSelecting]=useState(false);

  const enterSelection=useCallback((initialId?:string)=>{
    setIsSelecting(true);
    if(initialId){
      setSelectedIds(new Set([initialId]));
    }
  },[]);

  const exitSelection=useCallback(()=>{
    setIsSelecting(false);
    setSelectedIds(new Set());
  },[]);

  const toggle=useCallback((id:string)=>{
    setSelectedIds(prev=>{
      const next=new Set(prev);
      if(next.has(id)){
        next.delete(id);
      }else{
        next.add(id);
      }
      return next;
    });
  },[]);

  const select=useCallback((id:string)=>{
    setSelectedIds(prev=>new Set(prev).add(id));
  },[]);

  const selectAll=useCallback((ids:string[])=>{
    setSelectedIds(new Set(ids));
  },[]);

  const deselectAll=useCallback(()=>{
    setSelectedIds(new Set());
  },[]);

  const isSelected=useCallback((id:string)=>selectedIds.has(id),[selectedIds]);

  useBackLayer(isSelecting,exitSelection);

  useEscapeToLeave(isSelecting&&!covered,exitSelection);

  return {
    selectedIds,
    isSelecting,
    enterSelection,
    exitSelection,
    toggle,
    select,
    selectAll,
    deselectAll,
    isSelected,
  };
}
