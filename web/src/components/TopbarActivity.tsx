import {LoaderCircle} from 'lucide-react';

/** The shell's one sign of reads and saves under way. Its place in the bar is always there, so nothing moves. */
export function TopbarActivity({active}:{active:boolean}){
  return <div className="topbar-activity" role="status" aria-label="Activity indicator" aria-live="polite">
    {active&&<span className="topbar-activity-indicator"><LoaderCircle size={16} className="topbar-activity-spinner" aria-hidden="true"/><span className="sr-only">Working…</span></span>}
  </div>;
}
