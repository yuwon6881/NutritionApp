import type {AppState,Mutation,SyncAcknowledgement} from '../types';
import {shiftDate} from './energyBalance';
import {today} from './format';
import {isViewChoice} from './viewChoice';

/**
 * True when a write's own answer already tells this device everything the write changed, so the account does not
 * have to be read again. The revision must follow the one held here, or another device saved something in between.
 * A card view is held in full. So is food logged today: maintenance, targets and past days only read finished days.
 */
export function settlesLocally(state:AppState,op:Mutation,saved:SyncAcknowledgement):boolean{
  const day=today(state.profile?.timeZone);
  if(!saved.bootstrapEtag||saved.revision!==state.revision+1||state.end!==shiftDate(day,1))return false;
  if(isViewChoice(op))return true;
  const row=op.kind==='entry'?saved.entries?.find(entry=>entry.id===op.recordId):undefined;
  if(!row||row.date<day)return false;
  const before=state.entries.find(entry=>entry.id===op.recordId);
  return before?before.date>=day:op.expectedRevision===0;
}
