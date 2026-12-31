import {useEffect,useRef,type RefObject} from 'react';
import {validateFields} from '../ui/Form';

/**
 * What stops a plan step is said in that step: beside the answer it is about where there is one, else in one notice
 * above the answers. `holdAt` opens the step first when the person is somewhere else.
 */
export function useStepNotice<T extends string>({step,stage,go,setError}:{
  step:T;
  stage:RefObject<HTMLElement|null>;
  go:(step:T)=>void;
  setError:(message:string)=>void;
}){
  const held=useRef('');
  const say=(message:string)=>{if(validateFields(stage.current))setError(message);};
  useEffect(()=>{
    const message=held.current;
    held.current='';
    if(message)say(message);
  },[step]);
  return {
    holdAt:(target:T,message:string)=>{
      if(target===step){say(message);return;}
      held.current=message;
      go(target);
    },
    /** For a step that already says what is wrong. */
    showProblem:()=>stage.current?.querySelector('.field-error,.card-feedback')?.scrollIntoView({block:'nearest',behavior:'instant'}),
  };
}
