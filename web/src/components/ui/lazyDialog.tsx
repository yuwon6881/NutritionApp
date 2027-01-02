import {useEffect,useState,type ComponentType} from 'react';

/**
 * A dialog whose code loads apart from the first bundle. It opens in the same frame once `preload` has fetched that code:
 * `React.lazy` would first show its fallback, and React keeps any fallback up for 0.3 s even when the code is already here.
 * Code that cannot be fetched is an error for the boundary around it, and the next opening asks for it again.
 */
export function lazyDialog<P extends object>(load:()=>Promise<ComponentType<P>>){
  let Loaded:ComponentType<P>|undefined;
  let pending:Promise<ComponentType<P>>|undefined;
  const fetchCode=()=>pending??=load().then(component=>Loaded=component).finally(()=>{pending=undefined;});

  function LazyDialog(props:P){
    const [Dialog,setDialog]=useState(()=>Loaded);
    const [failure,setFailure]=useState<{error:unknown}>();
    useEffect(()=>{
      if(Dialog)return;
      let gone=false;
      fetchCode().then(component=>{if(!gone)setDialog(()=>component);},(error:unknown)=>{if(!gone)setFailure({error});});
      return()=>{gone=true;};
    },[Dialog]);
    if(failure)throw failure.error;
    return Dialog?<Dialog {...props}/>:null;
  }
  LazyDialog.preload=():Promise<void>=>Loaded?Promise.resolve():fetchCode().then(()=>{},()=>{/* Opening it asks again, and says so if that fails too. */});
  return LazyDialog;
}
