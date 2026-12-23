import {useEffect,useRef,useState} from 'react';
import {Check,Plus} from 'lucide-react';
import {Button} from './ui/Button';

/** How long the tick stays. */
const ADDED_MS=1200;
/** A second tap this soon is a slip. After it, a tap counts again: a second helping, or a change of mind after Undo. */
const SLIP_MS=500;

/** The "+" on a food row: adds the food at its usual portion without opening the review. */
export function AddFoodButton({name,onAdd}:{name:string;onAdd:()=>Promise<boolean>}){
  const [added,setAdded]=useState(false);
  const busy=useRef(false);
  const timer=useRef(0);
  const addedAt=useRef(-SLIP_MS);
  useEffect(()=>()=>window.clearTimeout(timer.current),[]);
  const add=async()=>{
    if(busy.current||performance.now()-addedAt.current<SLIP_MS)return;
    busy.current=true;
    const saved=await onAdd();
    busy.current=false;
    if(!saved)return;
    addedAt.current=performance.now();
    setAdded(true);
    window.clearTimeout(timer.current);
    timer.current=window.setTimeout(()=>setAdded(false),ADDED_MS);
  };
  return <Button variant="tertiary" size="icon" className="food-add-button" data-added={added||undefined} aria-label={`Add ${name} to batch`} onClick={()=>void add()}>
    {added?<Check size={20} aria-hidden="true"/>:<Plus size={20} aria-hidden="true"/>}
  </Button>;
}
