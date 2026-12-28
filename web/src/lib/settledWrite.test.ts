import {expect,it} from 'vitest';
import type {AppState,Entry,LocalData,Mutation,SyncAcknowledgement} from '../types';
import {shiftDate} from './energyBalance';
import {today} from './format';
import {acknowledgeLocalWrite} from './nutritionAcknowledgement';

const day=today('UTC');
const entry=(id:string,date:string,revision=3):Entry=>({id,date,revision,deleted:false,name:'Rice',calories:200,protein:null,carbs:null,fat:null,fiber:null,source:'manual',quantity:1,unit:'serving'});
const state:AppState={id:'a',displayName:'A',revision:3,profileRevision:1,profile:{timeZone:'UTC'} as AppState['profile'],start:shiftDate(day,-89),end:shiftDate(day,1),
  entries:[entry('old',shiftDate(day,-2)),entry('now',day)],foods:[],weights:[],days:[],plans:[],settings:{checkInWeekday:1,revision:1}};
const local:LocalData={state,queue:[],bootstrapEtag:'"3"'};
const op=(patch:Partial<Mutation>={}):Mutation=>({id:'m',kind:'entry',recordId:'new',expectedRevision:0,delete:false,data:{...entry('new',day),revision:undefined},...patch});
const saved=(row:Entry,patch:Partial<SyncAcknowledgement>={}):SyncAcknowledgement=>({revision:4,entries:[row],bootstrapEtag:'"4"',...patch});
const etag=(mutation:Mutation,ack:SyncAcknowledgement,from:LocalData=local)=>acknowledgeLocalWrite({...from,queue:[mutation]},mutation,ack.revision,ack).bootstrapEtag;

it('takes the server’s row and its validator for food logged, changed or removed today',()=>{
  const row={...entry('new',day,4),name:'Rice, cooked'};
  const next=acknowledgeLocalWrite({...local,queue:[op()]},op(),4,saved(row));
  expect(next.state.entries.find(item=>item.id==='new')).toEqual(row);
  expect(next).toMatchObject({bootstrapEtag:'"4"',queue:[]});
  const change=op({recordId:'now',expectedRevision:3,data:{...entry('now',day),calories:250}});
  expect(etag(change,saved({...entry('now',day,4),calories:250}))).toBe('"4"');
  expect(etag({...change,delete:true,data:{}},saved({...entry('now',day,4),deleted:true}))).toBe('"4"');
});

it('takes the validator for a card view choice',()=>{
  const view=op({kind:'settings',recordId:'a',data:{energyChartView:'balance'}});
  expect(etag(view,{revision:4,bootstrapEtag:'"4"'})).toBe('"4"');
  expect(etag(op({kind:'settings',recordId:'a',data:{checkInWeekday:2}}),{revision:4,bootstrapEtag:'"4"'})).toBeUndefined();
});

it('asks for the account again when the answer leaves something out',()=>{
  const row=entry('new',day,4);
  // Another device saved in between.
  expect(etag(op(),saved({...row,revision:5},{revision:5}))).toBeUndefined();
  // Past food moves maintenance; so does food leaving a past day, and a row this device never held may have.
  expect(etag(op({data:entry('new',shiftDate(day,-1))}),saved(entry('new',shiftDate(day,-1),4)))).toBeUndefined();
  expect(etag(op({recordId:'old',expectedRevision:3,data:entry('old',day)}),saved(entry('old',day,4)))).toBeUndefined();
  expect(etag(op({recordId:'far',expectedRevision:2,data:entry('far',day)}),saved(entry('far',day,4)))).toBeUndefined();
  // A server before this answer, a repeated request, and an account already known to be behind.
  expect(etag(op(),{revision:4})).toBeUndefined();
  expect(etag(op(),saved(row,{bootstrapEtag:null}))).toBeUndefined();
  expect(etag(op(),saved(row),{...local,bootstrapEtag:undefined})).toBeUndefined();
  // The window still ends yesterday, or shows a past date.
  expect(etag(op(),saved(row),{...local,state:{...state,end:day}})).toBeUndefined();
});
