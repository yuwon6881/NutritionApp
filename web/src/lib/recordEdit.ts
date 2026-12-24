import type {Entry,Food,Mutation,ProfileDraft,Weight} from '../types';

/**
 * A change on its way to the queue. An edit or deletion of a saved record names the version it was built from in
 * `basedOn`, which tells this device's own earlier save apart from another device's. It is never stored or sent.
 */
export type RecordEdit=Omit<Mutation,'id'|'holdUntil'>&{basedOn?:Entry|Food|Weight|ProfileDraft|null};

/**
 * Whether two copies of a record hold the same values, whatever their identity and revision. A copy this device has
 * just written holds only the fields it sent until the server fills in the rest, so a field either side lacks is not a
 * difference.
 */
export function sameRecord(left:object,right:object):boolean{
  const other=right as Record<string,unknown>;
  return Object.entries(left).every(([key,value])=>
    key==='id'||key==='revision'||value===undefined||other[key]===undefined||value===other[key]);
}
