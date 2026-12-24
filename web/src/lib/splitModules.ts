import {SPLIT_FILES_ID,type SplitModule} from './splitModuleNames';

// A browser remembers a script whose import failed, and Vite a stylesheet it has asked for, until the
// page reloads: importing again after a dropped connection fails at once, or succeeds unstyled. So a
// module's files are all downloaded first, which leaves nothing behind when it fails, and the import
// that follows reads them from the browser's cache.
const downloads=new Map<string,Promise<void>>();

async function fetchFile(file:string):Promise<void>{
  const response=await fetch(file);
  const missing=!response.ok||(response.headers.get('Content-Type')??'').includes('text/html');
  if(missing)throw new Error(`Could not download ${file} (${response.status}).`);
  await response.arrayBuffer();
}

function download(file:string):Promise<void>{
  const started=downloads.get(file);
  if(started)return started;
  const pending=fetchFile(file).catch(error=>{downloads.delete(file);throw error;});
  downloads.set(file,pending);
  return pending;
}

/** Empty on the development server, which has no built files to list. */
function filesFor(name:SplitModule):string[]{
  const list=document.getElementById(SPLIT_FILES_ID)?.textContent;
  return list?(JSON.parse(list) as Record<SplitModule,string[]>)[name]:[];
}

/** Loads code that is split out of the first bundle in a way that can be tried again after a failure. */
export async function loadSplitModule<T>(name:SplitModule,load:()=>Promise<T>):Promise<T>{
  await Promise.all(filesFor(name).map(download));
  return load();
}
