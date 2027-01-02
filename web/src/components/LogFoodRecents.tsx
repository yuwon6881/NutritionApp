import type {EnergyUnit,Entry} from '../types';
import {picksHourLabel,type RecentFoodSections} from '../lib/recentFoodSections';
import {RecentFoodCard} from './RecentFoodCard';

type RowActions={energyUnit:EnergyUnit;onPick:(entry:Entry)=>void;onAdd:(entry:Entry)=>Promise<boolean>};

/** A titled group of foods from the diary. `offset` carries the entrance on from the group above. */
export function LoggedFoods({id,title,entries,offset=0,className='',energyUnit,onPick,onAdd}:RowActions&{id:string;title:string;entries:Entry[];offset?:number;className?:string}){
  if(!entries.length)return null;
  return <section className={`recent-foods-section ${className}`.trim()} aria-labelledby={id}>
    <div className="recent-foods-heading"><h4 id={id}>{title}</h4></div>
    <div className="recent-foods-grid">
      {entries.map((entry,index)=><RecentFoodCard key={entry.id} index={offset+index} entry={entry} energyUnit={energyUnit} onSelect={onPick} onAdd={onAdd}/>)}
    </div>
  </section>;
}

/** Foods shown before a search, one tap from the batch review: the ones usually logged around
 *  this time of day under their own "12 PM picks" heading, then recent and frequent foods. */
export function LogFoodRecents({sections:{aroundNow,latest},minutes,...actions}:RowActions&{sections:RecentFoodSections;minutes:number}){
  return <>
    <LoggedFoods id="search-picks-heading" title={`${picksHourLabel(minutes)} picks`} className="recent-foods-picks" entries={aroundNow} {...actions}/>
    <LoggedFoods id="search-recent-heading" title="Recent and frequent" className="recent-foods-group" entries={latest} offset={aroundNow.length} {...actions}/>
  </>;
}
