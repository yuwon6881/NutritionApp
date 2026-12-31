import {useEffect,useRef} from 'react';
import {CardFeedback} from './CardFeedback';

/**
 * Why a form or dialog could not finish: the shared failure card, right above its buttons. A save can be pressed
 * from anywhere in a long form, so the card comes into view when it appears.
 */
export function FormError({title,message}:{title?:string;message?:string|null}){
  const root=useRef<HTMLDivElement>(null);
  useEffect(()=>{if(message)root.current?.scrollIntoView({block:'nearest',behavior:'instant'});},[message]);
  return message?<div ref={root} className="form-error"><CardFeedback compact title={title} message={message}/></div>:null;
}
