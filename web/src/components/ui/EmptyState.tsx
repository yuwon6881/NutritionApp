import type {ReactNode} from 'react';
import {LineOutline} from './Skeleton';

type EmptyStateProps={
  title:string;
  /** Plain-language hint about what appears here or how to fill it. */
  description?:ReactNode;
  /** Optional call to action, usually a `Button`. */
  action?:ReactNode;
  /** `card` fills a panel, `inline` sits inside a list or chart, `compact` is a tight one-row hint. */
  size?:'card'|'inline'|'compact';
  /** Where a chart will be, its outline stands under the words, so the card already looks like itself. */
  plot?:'bars'|'line';
  /** Off where the surface around it already announces the same words. */
  announce?:boolean;
  className?:string;
};

const BARS=[38,56,30,64,48,72,42,60,34,68,52,46];

/** The one quiet "nothing here yet" surface: what is missing, how it fills, and the way to start. Words only, no picture of its own. */
export function EmptyState({title,description,action,size='inline',plot,announce=true,className}:EmptyStateProps){
  return <div className={`empty-state empty-state-${size}${className?` ${className}`:''}`} role={announce?'status':undefined}>
    <div className="empty-state-copy">
      <p className="empty-state-title">{title}</p>
      {description&&<p className="empty-state-description">{description}</p>}
    </div>
    {action&&<div className="empty-state-action">{action}</div>}
    {plot&&<div className="empty-state-plot" aria-hidden="true">{plot==='bars'
      ?BARS.map((height,index)=><i key={index} style={{height:`${height}%`}}/>)
      :<LineOutline/>}</div>}
  </div>;
}
