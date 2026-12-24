import {useCallback,useEffect,useState,type ComponentType,type ReactNode} from 'react';
import {reloadOnceIfOutdated} from '../../lib/freshShell';
import type {SplitModule} from '../../lib/splitModuleNames';
import {loadSplitModule} from '../../lib/splitModules';
import {CardFeedback} from './CardFeedback';
import {useOnlineStatus} from './useOnlineStatus';

const QUIET_RETRY_MS=15000;

type Phase='loading'|'ready'|'failed'|'retrying';

function FailedCard({title,retrying,triedAgain,onRetry}:{title:string;retrying:boolean;triedAgain:boolean;onRetry:()=>void}){
  const online=useOnlineStatus();
  return <div className="dashboard-wide-card lazy-card-failed">
    <CardFeedback tone={online?'error':'info'} title={`${title} could not load`}
      message={online?'Check your connection, then try again.':'It loads by itself when you are back online.'}
      action={{label:retrying?'Trying…':'Try again',onClick:onRetry,disabled:retrying}}
      // Code shared with another part of the app can have failed there, which only a reload clears.
      secondaryAction={online&&triedAgain?{label:'Reload app',onClick:()=>location.reload()}:undefined}/>
  </div>;
}

/**
 * A card whose code loads after the first paint. When the download fails, only this card says so: it
 * tries again on request, on reconnecting, on returning to the app, and quietly while it stays open.
 * A card without a `title` often has nothing to show, so it stays silent while it waits or fails.
 */
export function lazyCard<P extends object>({name,load,outline=null,title}:{
  name:SplitModule;
  load:()=>Promise<ComponentType<P>>;
  outline?:ReactNode;
  title?:string;
}){
  let Loaded:ComponentType<P>|null=null;
  let pending:Promise<void>|null=null;
  const fetchCard=():Promise<void>=>{
    pending??=loadSplitModule(name,load).then(component=>{Loaded=component;},error=>{
      console.warn(error);
      void reloadOnceIfOutdated();
      throw error;
    }).finally(()=>{pending=null;});
    return pending;
  };

  return function LazyCard(props:P){
    const [phase,setPhase]=useState<Phase>(Loaded?'ready':'loading');
    const [triedAgain,setTriedAgain]=useState(false);
    const open=useCallback(()=>fetchCard().then(()=>setPhase('ready'),()=>setPhase('failed')),[]);

    useEffect(()=>{if(!Loaded)void open();},[open]);
    useEffect(()=>{
      if(phase!=='failed')return;
      const retryQuietly=()=>{if(document.visibilityState==='visible'&&navigator.onLine!==false)void open();};
      const timer=window.setInterval(retryQuietly,QUIET_RETRY_MS);
      window.addEventListener('online',retryQuietly);
      document.addEventListener('visibilitychange',retryQuietly);
      return ()=>{
        window.clearInterval(timer);
        window.removeEventListener('online',retryQuietly);
        document.removeEventListener('visibilitychange',retryQuietly);
      };
    },[phase,open]);

    if(phase==='ready'&&Loaded){
      const Card=Loaded;
      return <Card {...props}/>;
    }
    if(phase==='loading')return outline;
    if(!title)return null;
    return <FailedCard title={title} retrying={phase==='retrying'} triedAgain={triedAgain}
      onRetry={()=>{setPhase('retrying');void open().then(()=>setTriedAgain(true));}}/>;
  };
}
