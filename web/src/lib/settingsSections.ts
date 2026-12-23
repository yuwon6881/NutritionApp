/** The parts of Settings. Below 1024 px each opens as its own page from the menu. */
export type SettingsSectionId='general'|'diary'|'notifications'|'connections'|'device';

const RETURN_KEY='nutrition-settings-return';

/** Notes, for this tab, that the person left from Connected apps for another app's consent page. */
export function rememberConnectionReturn(){
  try{sessionStorage.setItem(RETURN_KEY,'connections');}catch{/* Storage is off: Settings opens on its menu. */}
}
export function forgetConnectionReturn(){
  try{sessionStorage.removeItem(RETURN_KEY);}catch{/* Nothing was stored. */}
}

/** Coming back from Google or Workout, the connection is what the person is looking for. */
export function settingsSectionOnArrival(search:string,connecting:boolean):SettingsSectionId|null{
  const params=new URLSearchParams(search);
  if(connecting||params.has('google_health')||params.has('central_error'))return 'connections';
  try{return sessionStorage.getItem(RETURN_KEY)==='connections'?'connections':null;}catch{return null;}
}
