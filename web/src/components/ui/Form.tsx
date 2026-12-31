import {useId,useLayoutEffect,useRef,useState,type FormHTMLAttributes,type HTMLAttributes,type ReactNode,type Ref} from 'react';
import {TriangleAlert} from 'lucide-react';
import {constraintMessage} from '../../lib/validation';

const fields=new WeakMap<HTMLElement,()=>boolean>();

/** Validate only mounted controls in this form/step, in their visual DOM order. */
export function validateFields(root:HTMLElement|null):boolean {
  if(!root)return false;
  let first:HTMLElement|undefined;
  for(const field of root.querySelectorAll<HTMLElement>('[data-validation-field]')){
    if(fields.get(field)?.()===false&&!first)first=field;
  }
  if(first){
    const control=first.querySelector<HTMLElement>('[data-validation-focus],input:not([aria-hidden="true"]),textarea,select:not([aria-hidden="true"])');
    first.scrollIntoView({block:'nearest',behavior:'instant'});
    control?.focus({preventScroll:true});
    // A submit button may reclaim focus after the submit event finishes. Reassert
    // the first-invalid target on the next frame so the error remains actionable.
    window.requestAnimationFrame(()=>{if(control?.isConnected)control.focus({preventScroll:true});});
  }
  return !first;
}

export function Form({onSubmit,children,...props}:FormHTMLAttributes<HTMLFormElement>){
  return <form {...props} noValidate onSubmit={event=>{
    event.preventDefault();
    if(validateFields(event.currentTarget))onSubmit?.(event);
  }}>{children}</form>;
}

/** What is wrong with an answer, right under the control or group it is about. */
export function FieldError({id,children}:{id?:string;children:ReactNode}){
  return <small id={id} className="field-error" role="alert"><TriangleAlert aria-hidden="true"/><span>{children}</span></small>;
}

type FieldFrameProps=HTMLAttributes<HTMLDivElement>&{
  label:string;
  /** Said when a required answer is left out, where "Enter" or "Choose" and the label would not make a sentence. */
  missing?:string;
  validate?:()=>string|undefined;
  ref?:Ref<HTMLDivElement>;
};

/** A frame round a list answers for the list; each field inside it answers for itself, so nothing is said twice. */
function ownTargets<T extends HTMLElement>(frame:HTMLElement|null,selector:string):T[]{
  return Array.from(frame?.querySelectorAll<T>(selector)??[]).filter(target=>target.closest('[data-validation-field]')===frame);
}

/** Shared presentation also covers controls whose native input is visually hidden. */
export function FieldFrame({label,missing,validate,ref:externalRef,children,...props}:FieldFrameProps){
  const root=useRef<HTMLDivElement>(null);
  const touched=useRef(false);
  const messageRef=useRef('');
  const [message,setMessage]=useState('');
  const errorId=useId();
  const check=()=>{
    const controls=ownTargets<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>(root.current,'input,select,textarea');
    const enabled=controls.filter(control=>!control.disabled);
    const error=controls.length>0&&enabled.length===0?'':enabled.map(control=>constraintMessage(control,controls.length>1&&control.getAttribute('aria-label')||label,missing)).find(Boolean)||validate?.()||'';
    if(messageRef.current!==error){messageRef.current=error;setMessage(error);}
    return !error;
  };
  useLayoutEffect(()=>{
    const element=root.current!;
    fields.set(element,()=>{touched.current=true;return check();});
    if(touched.current)check();
    const targets=ownTargets<HTMLElement>(element,'[data-validation-focus],[role=radiogroup],input,select,textarea');
    targets.forEach(target=>{
      const descriptions=(target.getAttribute('aria-describedby')??'').split(' ').filter(id=>id&&id!==errorId);
      if(message)descriptions.push(errorId);
      if(descriptions.length)target.setAttribute('aria-describedby',descriptions.join(' '));else target.removeAttribute('aria-describedby');
      // One choice of a group is never wrong by itself; the group is.
      if(message&&!(target instanceof HTMLInputElement&&target.type==='radio'))target.setAttribute('aria-invalid','true');else target.removeAttribute('aria-invalid');
    });
    return()=>{fields.delete(element);};
  });
  return <div {...props} ref={element=>{
    root.current=element;
    if(typeof externalRef==='function')externalRef(element);else if(externalRef)externalRef.current=element;
  }} data-validation-field data-invalid={message?true:undefined}
    onBlurCapture={event=>{
      // Closing a dirty modal is a discard intent, not a form interaction. Keep
      // the field untouched so an empty value does not flash an error first.
      if(event.currentTarget.closest('[data-modal-dismiss-intent="true"]'))return;
      // Moving focus to submit must not insert an error block between mousedown
      // and mouseup; that layout shift can make a real pointer click miss.
      const related=event.relatedTarget;
      if(related instanceof HTMLElement&&related.closest('button, [role="button"]'))return;
      if(!event.currentTarget.contains(event.relatedTarget as Node|null)){touched.current=true;check();}
    }} onChangeCapture={()=>{if(touched.current)queueMicrotask(()=>{if(root.current)check();});}}>
    {children}
    {message&&<FieldError id={errorId}>{message}</FieldError>}
  </div>;
}
