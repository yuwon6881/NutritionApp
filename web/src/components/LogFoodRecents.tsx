import type {EnergyUnit,Entry} from '../types';
import {picksHourLabel,type RecentFoodSections} from '../lib/recentFoodSections';
import {RecentFoodCard} from './RecentFoodCard';

/** Foods shown before a search, one tap from the batch review: the ones usually logged around
 *  this time of day under their own "12 PM picks" heading, then recent and frequent foods. */
export function LogFoodRecents({sections,minutes,energyUnit,onPick,onAdd}:{sections:RecentFoodSections;minutes:number;energyUnit:EnergyUnit;onPick:(entry:Entry)=>void;onAdd:(entry:Entry)=>Promise<boolean>}){
  const {aroundNow,latest}=sections;
  if(!aroundNow.length&&!latest.length)return null;
  const hour=picksHourLabel(minutes);
  const hint=<small>+ adds your last portion</small>;
  const grid=(entries:Entry[],offset:number)=><div className="recent-foods-grid">
    {entries.map((entry,index)=><RecentFoodCard key={entry.id} index={offset+index} entry={entry} energyUnit={energyUnit} onSelect={onPick} onAdd={onAdd}/>)}
  </div>;
  return <>
    {aroundNow.length>0&&<section className="recent-foods-section recent-foods-picks" aria-labelledby="search-picks-heading">
      <div className="recent-foods-heading">
        <h4 id="search-picks-heading">{hour} picks</h4>
        {hint}
      </div>
      {grid(aroundNow,0)}
    </section>}
    {latest.length>0&&<section className="recent-foods-section" aria-labelledby="search-recent-heading">
      <div className="recent-foods-heading">
        <h4 id="search-recent-heading">Recent and frequent</h4>
        {!aroundNow.length&&hint}
      </div>
      <div className="recent-foods-group" role="group" aria-labelledby="search-recent-heading">
        {grid(latest,aroundNow.length)}
      </div>
    </section>}
  </>;
}
