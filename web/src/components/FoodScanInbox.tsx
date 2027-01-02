import {useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {FilePen,RotateCcw,ScanLine,UtensilsCrossed} from 'lucide-react';
import type {EnergyUnit} from '../types';
import {openParkedFoodScan} from '../lib/foodScanQueue';
import {deliveredMessage,scanActionDetail,scanActionLabel,type ScanAction} from '../lib/foodScanSummary';
import {longDate,today} from '../lib/format';
import {hapticTick} from '../lib/haptics';
import {useFoodScanInbox} from './useFoodScanInbox';
import {ActionSheet} from './ui/ActionSheet';
import {Button} from './ui/Button';
import {showAction} from './ui/UndoToast';
import {WorkingLine} from './ui/WorkingLine';
import './food-scan-inbox.css';

const icons={batch:UtensilsCrossed,label:FilePen,failed:RotateCcw,waiting:ScanLine};

/**
 * Food estimates in the top bar: running ones say so there, and finished, failed or unsent ones keep one button
 * until they are dealt with. The bar holds its height whatever it says, so nothing on the page moves.
 */
export function FoodScanInbox({accountId,zone,energyUnit,onOpen}:{
  accountId:string;
  zone?:string;
  energyUnit:EnergyUnit;
  onOpen:(date:string,step:'batch'|'scan')=>void;
}){
  const button=useRef<HTMLButtonElement>(null);
  const [listing,setListing]=useState(false);
  const openRef=useRef(onOpen);
  openRef.current=onOpen;
  const openScan=(scan:{id:string;date:string})=>{
    void openParkedFoodScan(accountId,scan).then(found=>{if(found)openRef.current(scan.date,'scan');}).catch(()=>{ /* The button stays, so it can be tried again. */ });
  };
  const items=useFoodScanInbox(accountId,zone,{
    onDelivered:(date,lines)=>{
      hapticTick('success');
      showAction(deliveredMessage(lines,energyUnit),{label:'Review',run:()=>openRef.current(date,'batch')});
    },
    onLabelReady:scan=>{
      hapticTick('success');
      showAction('Nutrition label read',{label:'Review',run:()=>openScan(scan)});
    },
    onFailed:scan=>{
      hapticTick('warning');
      showAction(scan.mode==='label'?'Could not read your nutrition label':'Could not estimate your meal',{label:'Open',run:()=>openScan(scan)});
    },
  });
  const actions=items.filter((item):item is ScanAction=>item.kind!=='running');
  const running=items.find(item=>item.kind==='running')?.count??0;
  const act=(item:ScanAction)=>{if(item.kind==='batch')onOpen(item.date,'batch');else openScan(item.scan);};
  const dated=(item:ScanAction)=>{
    const date=item.kind==='batch'?item.date:item.scan.date;
    return date===today(zone)?scanActionLabel(item):`${scanActionLabel(item)}, ${longDate(date)}`;
  };
  const [only]=actions;
  const several=actions.length>1;
  return <>
    <span className={actions.length?'sr-only':'scan-spot-running'} role="status">{running>0&&<>Analyzing{running>1&&<> {running}<span className="sr-only"> scans</span></>}</>}</span>
    {running>0&&<WorkingLine/>}
    {only&&<Button ref={button} variant="tertiary" className="scan-spot" data-tone={actions.every(item=>item.kind==='failed')?'error':undefined}
      aria-label={several?undefined:dated(only)} aria-haspopup={several?'dialog':undefined} onClick={()=>several?setListing(true):act(only)}>
      <span>{several?`${actions.length} to review`:scanActionLabel(only)}</span>
    </Button>}
    {/* Outside the bar, whose own button sizes would reach into the list. */}
    {createPortal(<ActionSheet isOpen={listing} onClose={()=>setListing(false)} restoreFocus={button.current} title="Food to review" subtitle=""
      options={actions.map(item=>{const Icon=icons[item.kind];return {id:item.key,label:dated(item),description:scanActionDetail(item,energyUnit),icon:<Icon size={20}/>,onClick:()=>act(item)};})}/>,document.body)}
  </>;
}
