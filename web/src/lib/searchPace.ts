/**
 * How long a food search waits after the last letter. The server allows 60 food lookups a minute, barcodes included, and
 * a search sent and then overtaken by the next letter still counts. A few foods a minute never come near that, so the
 * answer starts almost at once; only someone typing without a break is slowed down, long before the server would refuse.
 */
const WINDOW_MS=60_000;
/** Typed searches one minute may hold; the rest of the 60 stay free for barcodes and for opening a food. */
const TYPED_SEARCHES=50;
const STEPS=[{under:20,pause:300},{under:36,pause:700},{under:TYPED_SEARCHES,pause:1200}] as const;

/** The pause before the next typed search, from the times (ms, oldest first) that earlier ones were sent. */
export function typingPause(sent:readonly number[],now:number):number{
  const recent=sent.filter(at=>now-at<WINDOW_MS);
  const step=STEPS.find(item=>recent.length<item.under);
  if(step)return step.pause;
  // A full minute: wait until enough of it has passed for one more.
  return Math.max(STEPS[STEPS.length-1].pause,recent[recent.length-TYPED_SEARCHES]+WINDOW_MS-now);
}

// The limit belongs to the account and not to one opening of the dialog, so the times outlive it.
let sent:number[]=[];
export function noteSearch(now=Date.now()){sent=[...sent.filter(at=>now-at<WINDOW_MS),now];}
export const nextSearchPause=(now=Date.now())=>typingPause(sent,now);
