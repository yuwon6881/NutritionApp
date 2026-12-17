export type NutritionPushKind='check-in'|'food-estimate';

/** The only page each kind of push may open. */
const ROUTES:Record<NutritionPushKind,string>={'check-in':'/coach','food-estimate':'/food-log'};

/** Fixed generic wording: a notification can appear on a lock screen. */
export const PUSH_NOTICES:Record<NutritionPushKind,{title:string;body:string;tag:string}>={
  'check-in':{title:'Nutrition check-in',body:'Open Nutrition to review your check-in.',tag:'nutrition-check-in'},
  'food-estimate':{title:'Food estimate finished',body:'Open Nutrition to review it.',tag:'nutrition-food-estimate'},
};

export interface NutritionReminderPayload{
  kind:NutritionPushKind;
  route:string;
}

/** A tapped notification's destination, or the Dashboard when it is not one of ours. */
export function safePushRoute(value:unknown):string{
  return typeof value==='string'&&Object.values(ROUTES).includes(value)?value:'/';
}

function isObject(value:unknown):value is Record<string,unknown>{return typeof value==='object'&&value!==null;}

export function parseNutritionReminderPayload(value:unknown):NutritionReminderPayload|null{
  const envelope=isObject(value)?value:null;
  const data=envelope&&isObject(envelope.data)?envelope.data:envelope;
  if(!data||(data.kind!=='check-in'&&data.kind!=='food-estimate'))return null;
  return data.route===ROUTES[data.kind]?{kind:data.kind,route:ROUTES[data.kind]}:null;
}
