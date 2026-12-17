import {getOrCreatePushDeviceId} from './deviceId';

const key=(accountId:string)=>`nutrition-estimate-alerts-off:${accountId}`;

/** Scans live on the device that started them, so their alert is a choice for this device, on until turned off. */
export function estimateAlertsEnabled(accountId:string):boolean{
  try{return localStorage.getItem(key(accountId))===null;}
  catch{return false;}
}

export function setEstimateAlertsEnabled(accountId:string,enabled:boolean):void{
  try{
    if(enabled)localStorage.removeItem(key(accountId));
    else localStorage.setItem(key(accountId),'1');
  }catch{/* Without storage the alert stays off, which estimateAlertsEnabled also reports. */}
}

/** Names this device to the server with a scan; it sends nothing unless the device is also subscribed. */
export function estimateAlertHeaders(accountId:string):Record<string,string>{
  return estimateAlertsEnabled(accountId)?{'X-Nutrition-Notify-Device':getOrCreatePushDeviceId()}:{};
}
