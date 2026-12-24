import {weekStart} from './checkIn';
export {weekStart};
export const shiftDate=(date:string,days:number)=>new Date(Date.parse(date)+days*86400000).toISOString().slice(0,10);
