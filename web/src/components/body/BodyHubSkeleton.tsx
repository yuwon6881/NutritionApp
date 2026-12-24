import {SkeletonBlock} from '../ui/Skeleton';
import {SkeletonStats} from '../ui/ChartSkeletons';

const ROWS=['Measurements & records','Photo gallery'];

/** Placeholder for the Body hub, built on its real layout and titles so the loaded view replaces it in place. */
export function BodyHubSkeleton(){
  return <section className="panel physique physique-photo-home" aria-busy="true">
    <p className="sr-only" role="status">Opening body records…</p>
    <div className="section-heading"><div><h2>Body</h2></div><SkeletonBlock width={132} height={44} radius={999}/></div>
    <SkeletonStats/>
    <div className="body-hub-list" aria-hidden="true">
      {ROWS.map(name=><div key={name} className="body-hub-row">
        <div className="body-hub-text"><p className="body-hub-skeleton-name">{name}</p><SkeletonBlock width="70%" height={11} className="body-hub-status-skeleton"/></div>
        <div className="body-hub-actions">{[0,1].map(index=><SkeletonBlock key={index} height={44} radius={999} className="body-hub-skeleton-action"/>)}</div>
      </div>)}
    </div>
  </section>;
}
