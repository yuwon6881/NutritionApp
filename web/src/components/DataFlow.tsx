import {ArrowDownToLine,ArrowUpFromLine} from 'lucide-react';

/** What a connected app gives this one and what it is sent back, as an arrow in and an arrow out. No arrow out means nothing leaves. */
export const DataFlow=({reads,sends}:{reads:string;sends?:string})=><p className="data-flow">
  <span><ArrowDownToLine size={14} aria-hidden="true"/><span className="sr-only">Reads </span>{reads}</span>
  {sends&&<span><ArrowUpFromLine size={14} aria-hidden="true"/><span className="sr-only">Sends </span>{sends}</span>}
</p>;
