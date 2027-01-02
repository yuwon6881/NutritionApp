import {useRef} from 'react';
import type {EnergyUnit} from '../types';
import {dismissFoodScan,openParkedFoodScan} from '../lib/foodScanQueue';
import {batchMessage,deliveredMessage,type ScanInboxItem} from '../lib/foodScanSummary';
import {longDate,today} from '../lib/format';
import {hapticTick} from '../lib/haptics';
import {useFoodScanInbox} from './useFoodScanInbox';
import {CardFeedback} from './ui/CardFeedback';
import {showAction} from './ui/UndoToast';
import './food-scan-inbox.css';

type ScanItem=Extract<ScanInboxItem,{scan:unknown}>;

/** Finished, failed and running estimates, kept in view on the Dashboard and Food Log until they are dealt with. */
export function FoodScanInbox({accountId,zone,energyUnit,show,onOpen}:{
  accountId:string;
  zone?:string;
  energyUnit:EnergyUnit;
  /** Results are still collected and announced on pages that do not show the cards. */
  show:boolean;
  onOpen:(date:string,step:'batch'|'scan')=>void;
}){
  const openRef=useRef(onOpen);
  openRef.current=onOpen;
  const openScan=(scan:{id:string;date:string})=>{
    void openParkedFoodScan(accountId,scan).then(found=>{if(found)openRef.current(scan.date,'scan');}).catch(()=>{ /* The card stays, so it can be tried again. */ });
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
  if(!show||!items.length)return null;
  const onDate=(date:string)=>date===today(zone)?'':` · ${longDate(date)}`;
  const scanTitle=(item:ScanItem)=>item.kind==='label'?'Nutrition label ready'
    :item.kind==='waiting'?'Scan not sent yet'
    :item.scan.mode==='label'?'Could not read label':'Could not estimate meal';
  return <section className="food-scan-inbox" aria-label="Food estimates">
    {items.map(item=>item.kind==='running'
      ?<CardFeedback key={item.key} tone="info" working title={item.count===1?'Analyzing your food':`Analyzing ${item.count} scans`} message="You can keep using the app. The result appears here."/>
      :item.kind==='batch'
      ?<CardFeedback key={item.key} tone="success" title={`${item.count} ${item.count===1?'food':'foods'} ready to log${onDate(item.date)}`} message={batchMessage(item,energyUnit)}
        action={{label:'Review batch',onClick:()=>onOpen(item.date,'batch')}}/>
      :<CardFeedback key={item.key} tone={item.kind==='failed'?'error':'info'} title={scanTitle(item)+onDate(item.scan.date)} message={item.message}
        action={{label:item.kind==='label'?'Review label':'Open scan',onClick:()=>openScan(item.scan)}}
        secondaryAction={item.kind==='label'?undefined:{label:'Dismiss',onClick:()=>void dismissFoodScan(accountId,item.scan).catch(()=>{ /* The card stays, so it can be tried again. */ })}}/>)}
  </section>;
}
