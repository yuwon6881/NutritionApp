import {useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {motionTiming,useReducedMotion} from './Motion';

/**
 * Commit the next live form immediately; animation never gates its controls or focus. Only the step's own
 * content slides in, from the side it lies on, while the card eases to its height: the step row and heading
 * above it hold still, so the row's marker is the one thing that travels.
 */
export function useCoachSteps<T extends string>(initial:T,order:readonly T[],scene:string){
  const reduceMotion=useReducedMotion();
  const [step,setStep]=useState(initial);
  const stage=useRef<HTMLDivElement>(null);
  const desired=useRef(initial);
  const current=useRef(initial);
  const direction=useRef(1);
  const animations=useRef<Animation[]>([]);
  /** How tall the content being left is, so the next one starts from there. */
  const height=useRef(0);
  const navigated=useRef(false);
  const content=()=>stage.current?.querySelector<HTMLElement>('.step-content')??null;
  const cancel=()=>{for(const animation of animations.current)animation.cancel();animations.current=[];};
  const go=(next:T)=>{
    height.current=content()?.offsetHeight??0;
    if(next===desired.current){
      if(next===current.current)return;
      cancel();
      navigated.current=true;
      current.current=next;
      setStep(next);
      return;
    }
    desired.current=next;
    direction.current=Math.sign(order.indexOf(next)-order.indexOf(current.current));
    cancel();
    if(next===current.current)return;
    navigated.current=true;
    current.current=next;
    setStep(next);
  };
  useLayoutEffect(()=>{
    cancel();
    if(!navigated.current||!stage.current)return;
    const focusHeading=()=>{
      const heading=stage.current?.querySelector<HTMLElement>('[data-step-heading]');
      heading?.focus({preventScroll:true});
      if(heading&&heading.getBoundingClientRect().top<0)stage.current?.scrollIntoView({block:'start'});
    };
    focusHeading();
    // Media-query changes can land in the same frame as a programmatic step
    // click. Reassert the destination focus only if focus left the step stage,
    // never stealing focus from a control the user or test already focused.
    const focusFrame=window.requestAnimationFrame(()=>{
      if(!stage.current?.contains(document.activeElement))focusHeading();
    });
    const from=height.current,entering=content();
    height.current=0;
    // Opening the plan at a step is the tab's own entrance; only a move between steps is animated here.
    if(!reduceMotion&&from&&entering){
      const timing=motionTiming('--motion-panel',240);
      animations.current=[
        entering.animate([{opacity:0,transform:`translateX(${direction.current*24}px)`},{opacity:1,transform:'translateX(0)'}],{...timing,fill:'none'}),
        entering.animate([{height:`${from}px`,overflowY:'clip'},{height:`${entering.offsetHeight}px`,overflowY:'clip'}],{...timing,fill:'none'})
      ];
    }
    return()=>window.cancelAnimationFrame(focusFrame);
  },[step,scene,reduceMotion]);
  useEffect(()=>{
    if(reduceMotion){
      cancel();
      if(desired.current!==current.current){navigated.current=true;current.current=desired.current;setStep(desired.current);}
    }
  },[reduceMotion]);
  useEffect(()=>cancel,[]);
  return {step,go,stage};
}

/** Animate the wrapper, never clip the live controls or their popovers. */
export function CoachLayout({children,className=''}:{children:ReactNode;className?:string}){
  return <div className={className}><div className="coach-layout-content">{children}</div></div>;
}

export function CoachWait({label,active=true}:{label:string;active?:boolean}){
  const [indicator,setIndicator]=useState(false);
  const [slow,setSlow]=useState(false);
  useEffect(()=>{
    setIndicator(false);setSlow(false);
    if(!active)return;
    const reveal=setTimeout(()=>setIndicator(true),180);
    const delay=setTimeout(()=>setSlow(true),8000);
    return()=>{clearTimeout(reveal);clearTimeout(delay);};
  },[active,label]);
  return <div className="coach-wait" role="status">
    {active&&<span className={`coach-wait-arc${indicator?' ready':''}`} aria-hidden="true"/>}
    <span>{label}{slow&&active&&<small>Taking longer than usual.</small>}</span>
  </div>;
}

/** Values are exact immediately; emphasize only once a burst of input settles. */
export function CoachNumber({children}:{children:ReactNode}){
  return <span className="coach-number">{children}</span>;
}
