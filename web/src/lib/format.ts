export const today=(zone='Asia/Kuala_Lumpur')=>new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export const number=(v:number|null|undefined,digits=0)=>v==null?'—':v.toLocaleString('en-MY',{maximumFractionDigits:digits});
/** Grams in a list of foods: whole, as in every total. A trace reads "<1", because 0 would say there is none. */
export const macroGrams=(v:number|null|undefined)=>v!=null&&v>0&&v<.5?'<1':number(v);
export function trend(points:{date:string;kg:number}[]){let previous:{date:string;kg:number}|undefined;return [...points].sort((a,b)=>a.date.localeCompare(b.date)).map(p=>{const elapsed=previous?(Date.parse(p.date)-Date.parse(previous.date))/86400000:0;const next={date:p.date,kg:previous?previous.kg+(1-Math.pow(.5,elapsed/7))*(p.kg-previous.kg):p.kg};previous=next;return next;});}

/** A calendar date (YYYY-MM-DD) as "Monday, Sep 28". Dates carry no time, so format them in UTC. */
export const longDate=(date:string)=>new Intl.DateTimeFormat('en',{weekday:'long',month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(`${date}T00:00:00Z`));

const dateFormat=(options:Intl.DateTimeFormatOptions)=>{
  const formatter=new Intl.DateTimeFormat('en',{...options,timeZone:'UTC'});
  return (date:string)=>formatter.format(new Date(`${date}T00:00:00Z`));
};
/** "Sep 28": chart axes and compact date ranges. */
export const shortDate=dateFormat({month:'short',day:'numeric'});
const weekdayDate=dateFormat({weekday:'short',month:'short',day:'numeric'});
/** True for a date in the year now running, which needs no year beside it. */
export const inThisYear=(date:string)=>date.slice(0,4)===today().slice(0,4);
/** "Mon, Sep 28" this year, "Mon, Sep 29, 2025" in any other: a chart readout. */
export const readoutDate=(date:string)=>weekdayDate(date)+(inThisYear(date)?'':`, ${date.slice(0,4)}`);
/** "Mon": the weekday above a daily bar. */
export const weekdayShort=dateFormat({weekday:'short'});
/** "Sep 28, 2026": a standalone date such as a phase start, end, or finish estimate. */
export const mediumDate=dateFormat({month:'short',day:'numeric',year:'numeric'});
/** A calendar date (YYYY-MM-DD) as "Sep 28, 2026"; any other text (an explanation) passes through. */
export const readableDate=(value:string)=>/^\d{4}-\d{2}-\d{2}$/.test(value)?mediumDate(value):value;
/** "Sep 28" this year and "Sep 28, 2027" in any other: a date inside a sentence or beside its name. Other text passes through. */
export const nearDate=(value:string)=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&inThisYear(value)?shortDate(value):readableDate(value);
/** "Sep 2026": a monthly bucket. */
export const monthYear=dateFormat({month:'short',year:'numeric'});
/** "Sep": the month on a date badge. */
export const monthShort=dateFormat({month:'short'});

/** Two letters for an avatar: first letters of the first two words, else the first two characters. */
/** Splits an email-style name before its "@" so a narrow column can wrap there instead of mid-word. */
export function splitAtSign(name:string):[string,string]{
  const at=name.indexOf('@');
  return at>0?[name.slice(0,at),name.slice(at)]:[name,''];
}

export function initials(name:string){
  const words=name.trim().split(/[\s._-]+/).filter(Boolean);
  return (words.length>1?words[0][0]+words[1][0]:name.trim().slice(0,2)).toUpperCase()||'?';
}

/** A count with its noun: "1 day", "4 weeks". */
export const plural=(count:number,noun:string)=>`${count} ${noun}${count===1?'':'s'}`;
