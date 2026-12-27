import type {ReactNode} from 'react';
import {today} from '../../lib/format';
import {syncedLabel} from '../../lib/workouts';

/** When a connected app last answered, small on a card's title line; `children` say what is going on now. */
export function SyncedAt({at,timeZone,stale=false,children}:{at:string|null|undefined;timeZone?:string|null;stale?:boolean;children?:ReactNode}){
  const zone=timeZone??'Asia/Kuala_Lumpur';
  const label=syncedLabel(at,zone,today(timeZone??undefined));
  if(!label&&!stale&&!children)return null;
  return <p className="synced-at" data-stale={stale||undefined}>
    {label&&<time dateTime={at!} title={new Date(at!).toLocaleString(undefined,{timeZone:zone,timeZoneName:'short'})}>Last synced {label}</time>}
    {stale&&<strong>Out of date</strong>}
    {children}
  </p>;
}
