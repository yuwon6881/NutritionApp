import {describe,expect,it} from 'vitest';
import type {AppState,Entry,Food,LocalData,Mutation,Weight} from '../types';
import {moveEntry} from './foodDiary';
import {acknowledgeLocalWrite} from './nutritionAcknowledgement';
import {enqueueMutation,project} from './projection';
import {sameRecord,type RecordEdit} from './recordEdit';
import {favouriteMutation} from './savedFoods';
import {foodToSearchResult} from './logFood';

const date='2026-12-24';
const entry:Entry={id:'entry',revision:4,deleted:false,date,time:'11:00',name:'Toast',calories:300,protein:null,fat:null,carbs:null,fiber:null,source:'manual',quantity:1,unit:'serving',portionLabel:null,portionGrams:null,measure:'g'};
const food:Food={id:'food',revision:4,deleted:false,name:'Granola',calories:400,protein:10,fat:12,carbs:60,fiber:7,source:'manual',servingGrams:100,measure:'g',favourite:false,barcode:null,ingredientsJson:'[]',portionsJson:'[]',cookedYieldGrams:null};
const weight:Weight={id:'weight',revision:4,deleted:false,date,kg:80.5,context:null,source:'manual'};
const state:AppState={id:'a',displayName:'A',revision:4,profileRevision:0,profile:null,start:date,end:date,entries:[],foods:[],weights:[],days:[],plans:[]};
const holding=(records:Partial<AppState>):LocalData=>({state:{...state,...records},queue:[]});
const queued=(local:LocalData,edit:RecordEdit)=>enqueueMutation(local,{...edit,id:'edit'}).queue.at(-1)!;

// What each screen sends for a record its dialog opened on revision 4, and that record saved elsewhere as revision 5.
const cases:{name:string;edit:RecordEdit;elsewhere:Partial<AppState>;resaved:Partial<AppState>}[]=[
  {name:'a diary edit',edit:{kind:'entry',recordId:entry.id,expectedRevision:4,delete:false,data:{...entry,calories:420},basedOn:entry},
    elsewhere:{entries:[{...entry,revision:5,calories:350}]},resaved:{entries:[{...entry,revision:5}]}},
  {name:'a diary move',edit:moveEntry(entry,'15:00')!,
    elsewhere:{entries:[{...entry,revision:5,calories:350}]},resaved:{entries:[{...entry,revision:5}]}},
  {name:'a diary deletion',edit:{kind:'entry',recordId:entry.id,expectedRevision:4,delete:true,data:entry,basedOn:entry},
    elsewhere:{entries:[{...entry,revision:5,quantity:2}]},resaved:{entries:[{...entry,revision:5}]}},
  {name:'a saved food edit',edit:{kind:'food',recordId:food.id,expectedRevision:4,delete:false,data:{...food,calories:420},basedOn:food},
    elsewhere:{foods:[{...food,revision:5,calories:450}]},resaved:{foods:[{...food,revision:5}]}},
  {name:'a favourite change',edit:favouriteMutation([food],foodToSearchResult(food)),
    elsewhere:{foods:[{...food,revision:5,portionsJson:'[{"label":"bowl","grams":60}]'}]},resaved:{foods:[{...food,revision:5}]}},
  {name:'a weigh-in edit',edit:{kind:'weight',recordId:weight.id,expectedRevision:4,delete:false,data:{date,kg:81.2},basedOn:weight},
    elsewhere:{weights:[{...weight,revision:5,kg:79.4}]},resaved:{weights:[{...weight,revision:5}]}},
  {name:'a weigh-in date change',edit:{kind:'weight_move',recordId:weight.id,expectedRevision:4,delete:false,data:{date:'2026-12-23',kg:80.5,sourceDate:date},basedOn:weight},
    elsewhere:{weights:[{...weight,revision:5,kg:79.4}]},resaved:{weights:[{...weight,revision:5}]}},
  {name:'a weigh-in deletion',edit:{kind:'weight',recordId:weight.id,expectedRevision:4,delete:true,data:weight,basedOn:weight},
    elsewhere:{weights:[{...weight,revision:5,kg:79.4}]},resaved:{weights:[{...weight,revision:5}]}},
];

describe('the revision an edit of a saved record is sent with',()=>{
  it.each(cases)('$name keeps its revision once another device has changed the record',({edit,elsewhere})=>{
    expect(queued(holding(elsewhere),edit).expectedRevision).toBe(4);
  });
  it.each(cases)('$name follows a newer revision that holds the same values',({edit,resaved})=>{
    expect(queued(holding(resaved),edit).expectedRevision).toBe(5);
  });
  it('keeps an edit of a record another device has deleted on its revision',()=>{
    const [{edit}]=cases;
    expect(queued(holding({entries:[{...entry,revision:5,deleted:true}]}),edit).expectedRevision).toBe(4);
    expect(queued(holding({entries:[]}),edit).expectedRevision).toBe(4);
  });
  it('never stores what an edit was built from',()=>{
    for(const {edit} of cases)expect(queued(holding({}),edit)).not.toHaveProperty('basedOn');
  });
});

it('a second edit built on a local copy follows the first once the server returns its full row',()=>{
  const first:Mutation={id:'first',kind:'entry',recordId:'entry',expectedRevision:0,delete:false,data:{date,name:'Toast',calories:300,quantity:1,unit:'serving',servingGrams:100}};
  let local=enqueueMutation(holding({}),first);
  const [shown]=project(local.state,local.queue).entries;
  const second:RecordEdit={kind:'entry',recordId:'entry',expectedRevision:shown.revision,delete:false,data:{...shown,calories:340},basedOn:shown};

  local=acknowledgeLocalWrite(local,first,5,{revision:5});
  expect(queued(local,second).expectedRevision).toBe(5);
  expect(queued(holding({entries:[{...entry,revision:5}]}),second).expectedRevision).toBe(5);
  // The same dialog, had another device replaced the row after the acknowledgement.
  expect(queued(holding({entries:[{...entry,revision:6,calories:350}]}),second).expectedRevision).toBe(0);
});

it('comparing two copies of a record ignores the revision and fields only one copy holds, but not a value that was set or cleared',()=>{
  expect(sameRecord(entry,{...entry,revision:9})).toBe(true);
  expect(sameRecord({...entry,time:undefined},entry)).toBe(true);
  expect(sameRecord(entry,{...entry,deletedAt:null})).toBe(true);
  expect(sameRecord(entry,{...entry,protein:12})).toBe(false);
  expect(sameRecord({...entry,protein:12},entry)).toBe(false);
});
