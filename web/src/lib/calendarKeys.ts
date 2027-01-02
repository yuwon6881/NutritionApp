const DAY=86_400_000;
const at=(iso:string)=>new Date(`${iso}T00:00:00Z`);
const isoOf=(date:Date)=>date.toISOString().slice(0,10);

/** The same day another month; a month too short for it gives its last day. */
function monthsOn(iso:string,months:number):string{
  const date=at(iso);
  const day=date.getUTCDate();
  const first=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+months,1));
  const last=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();
  first.setUTCDate(Math.min(day,last));
  return isoOf(first);
}

/** Where a key leads from a day in a calendar whose weeks start on Sunday, inside its bounds. Null for any other key. */
export function dayForKey(iso:string,key:string,shift:boolean,min?:string,max?:string):string|null{
  const days=(count:number)=>isoOf(new Date(at(iso).getTime()+count*DAY));
  const weekday=at(iso).getUTCDay();
  const next=key==='ArrowLeft'?days(-1)
    :key==='ArrowRight'?days(1)
    :key==='ArrowUp'?days(-7)
    :key==='ArrowDown'?days(7)
    :key==='Home'?days(-weekday)
    :key==='End'?days(6-weekday)
    :key==='PageUp'?monthsOn(iso,shift?-12:-1)
    :key==='PageDown'?monthsOn(iso,shift?12:1)
    :null;
  if(!next)return null;
  return min&&next<min?min:max&&next>max?max:next;
}
