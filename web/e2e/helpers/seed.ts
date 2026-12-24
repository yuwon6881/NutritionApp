import {expect,type APIRequestContext} from '@playwright/test';

export const testOrigin=process.env.NUTRITION_TEST_URL??'http://127.0.0.1:5088';
const headers={Origin:testOrigin,'X-Nutrition-Request':'1'};
const zone='Asia/Kuala_Lumpur';

export function todayInTestZone(){
  return new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
}

export interface SeedEntry {
  date?:string;
  name:string;
  time:string;
  calories:number;
  protein?:number;
  carbs?:number;
  fat?:number;
  fiber?:number;
  quantity?:number;
  unit?:string;
  measure?:string;
}

export interface SeedWeight {
  date:string;
  kg:number;
  context?:string|null;
}

export interface SeedOptions {
  extraWeights?:SeedWeight[];
  extraEntries?:SeedEntry[];
}

/**
 * Creates an isolated development user with an accepted plan, recent weigh-ins, and
 * today's food entries in one server request without wiping other users' data.
 * Never point this at production or a personal diary.
 */
export async function seedMobileUser(request:APIRequestContext,username:string,entries:SeedEntry[],options?:SeedOptions){
  const current=todayInTestZone();
  const weights:SeedWeight[]=[...(options?.extraWeights??[])];
  const allEntries:Array<SeedEntry&{date:string}>=[];

  for(let offset=6;offset>=0;offset--){
    const day=new Date(`${current}T12:00:00Z`);day.setUTCDate(day.getUTCDate()-offset);
    const date=day.toISOString().slice(0,10);
    weights.push({date,kg:80.5+offset*.1});
    // Past days with food keep the missed-day prompt from covering the page.
    if(offset>0)allEntries.push({date,name:'Porridge',calories:350,protein:12,carbs:55,fat:8,fiber:6,quantity:1,unit:'serving',measure:'g',time:'07:00'});
  }
  for(const entry of options?.extraEntries??[]){
    allEntries.push({
      date:entry.date??current,
      name:entry.name,
      calories:entry.calories,
      protein:entry.protein??10,
      carbs:entry.carbs??20,
      fat:entry.fat??5,
      fiber:entry.fiber??2,
      quantity:entry.quantity??1,
      unit:entry.unit??'serving',
      measure:entry.measure??'g',
      time:entry.time
    });
  }
  for(const entry of entries){
    allEntries.push({
      date:entry.date??current,
      name:entry.name,
      calories:entry.calories,
      protein:entry.protein??10,
      carbs:entry.carbs??20,
      fat:entry.fat??5,
      fiber:entry.fiber??2,
      quantity:entry.quantity??1,
      unit:entry.unit??'serving',
      measure:entry.measure??'g',
      time:entry.time
    });
  }

  const res=await request.post('/api/auth/dev-seed',{
    headers,
    data:{
      username,
      profile:{dateOfBirth:'1996-03-14',age:30,heightCm:170,weightKg:81,sex:'female',activity:1.4,goal:'maintain',maintenance:2500,timeZone:zone,phaseMode:'open',energyAdjustmentPercent:0},
      acceptPlan:true,
      weights,
      entries:allEntries
    }
  });
  expect(res.ok(),await res.text()).toBeTruthy();
  return request.storageState();
}
