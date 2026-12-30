import type {ReactNode} from 'react';
import {CloudCheck} from 'lucide-react';
import {today} from '../../lib/format';
import {syncedLabel} from '../../lib/workouts';

const TODAY='today at ';

/**
 * When a connected app last answered, small on a card's title line: a ticked cloud and the time. The refresh arrows stay
 * for buttons that refresh. `children` say what is going on now.
 */
export function SyncedAt({at,timeZone,stale=false,children}:{at:string|null|undefined;timeZone?:string|null;stale?:boolean;children?:ReactNode}){
  const zone=timeZone??'Asia/Kuala_Lumpur';
  const label=syncedLabel(at,zone,today(timeZone??undefined));
  if(!label&&!stale&&!children)return null;
  return <p className="synced-at" data-stale={stale||undefined}>
    {label&&<time dateTime={at!} title={new Date(at!).toLocaleString(undefined,{timeZone:zone,timeZoneName:'short'})}>
      {!stale&&<CloudCheck size={14} aria-hidden="true"/>}
      <span className="sr-only">Last synced {label.startsWith(TODAY)&&TODAY}</span>{label.startsWith(TODAY)?label.slice(TODAY.length):label}
    </time>}
    {stale&&<strong>Out of date</strong>}
    {children}
  </p>;
}
