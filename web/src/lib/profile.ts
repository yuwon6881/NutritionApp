import type {ProfileDraft} from '../types';
export function normalizeProfileSex<T extends ProfileDraft>(profile:T):T{
  return profile.sex==='male'?{...profile,pregnancyOrBreastfeeding:false}:profile;
}
export function profilesEqual(left:ProfileDraft|null|undefined,right:ProfileDraft|null|undefined){
  const canonical=(value:ProfileDraft|null|undefined)=>JSON.stringify(Object.entries(value??{}).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b)));
  return canonical(left)===canonical(right);
}
