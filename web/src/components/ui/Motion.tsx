import {useEffect,useLayoutEffect,useRef,useState,type CSSProperties,type ReactNode} from 'react';

const fallbackEase='cubic-bezier(.2,.8,.2,1)';

export function motionTiming(variable:string,fallback:number){
  const styles=getComputedStyle(document.documentElement);
  const value=styles.getPropertyValue(variable).trim();
  const duration=value.endsWith('ms')?Number.parseFloat(value):value.endsWith('s')?Number.parseFloat(value)*1000:NaN;
  return {
    duration:Number.isFinite(duration)?duration:fallback,
    easing:styles.getPropertyValue('--motion-ease').trim()||fallbackEase,
    fill:'both' as const
  };
}
type NavigationInput='keyboard'|'pointer';
let lastNavigationInput:NavigationInput='pointer';
let modalityReset:number|undefined;

function useNavigationInput(){
  useEffect(()=>{
    if(typeof window==='undefined')return;
    const mark=(origin:NavigationInput)=>{
      lastNavigationInput=origin;
      if(modalityReset!==undefined)window.clearTimeout(modalityReset);
      // Keep the origin through the synchronous React navigation commit, then
      // let an unrelated automatic state update use the neutral pointer mode.
      modalityReset=window.setTimeout(()=>{lastNavigationInput='pointer';modalityReset=undefined;},0);
    };
    const onKeyDown=(event:KeyboardEvent)=>{
      if(event.key==='Tab'||event.key==='Enter'||event.key===' '||event.key.startsWith('Arrow')||event.key==='Home'||event.key==='End')mark('keyboard');
    };
    const onPointerDown=()=>mark('pointer');
    window.addEventListener('keydown',onKeyDown,true);
    window.addEventListener('pointerdown',onPointerDown,true);
    return()=>{
      window.removeEventListener('keydown',onKeyDown,true);
      window.removeEventListener('pointerdown',onPointerDown,true);
    };
  },[]);
}

/** A single reactive reduced-motion preference shared by CSS and JS motion. */
export function useReducedMotion(){
  const [reduced,setReduced]=useState(()=>
    typeof window!=='undefined'&&window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );

  useEffect(()=>{
    if(typeof window==='undefined')return;
    const media=window.matchMedia('(prefers-reduced-motion: reduce)');
    const update=()=>setReduced(media.matches);
    update();
    media.addEventListener('change',update);
    return()=>media.removeEventListener('change',update);
  },[]);

  return reduced;
}

/** Animate a committed page after navigation. The destination is already live and interactive. */
export function MotionScene({sceneKey,children,className=''}:{sceneKey:string;children:ReactNode;className?:string}){
  const scene=useRef<HTMLDivElement>(null);
  const reduced=useReducedMotion();
  const first=useRef(true);
  const previousSceneKey=useRef(sceneKey);
  useNavigationInput();

  useLayoutEffect(()=>{
    const node=scene.current;
    if(!node)return;
    const heading=node.querySelector<HTMLElement>('[data-page-heading]');
    if(first.current){
      first.current=false;
      previousSceneKey.current=sceneKey;
      if(reduced)return;
      const landingAnimation=node.animate(
        [{opacity:0,transform:'translateY(10px)'},{opacity:1,transform:'translateY(0)'}],
        motionTiming('--motion-panel',240)
      );
      landingAnimation.onfinish=()=>{
        landingAnimation.cancel();
        node.style.removeProperty('opacity');
        node.style.removeProperty('transform');
      };
      return()=>{
        landingAnimation.cancel();
        node.style.removeProperty('opacity');
        node.style.removeProperty('transform');
      };
    }
    const transitioned=previousSceneKey.current!==sceneKey;
    previousSceneKey.current=sceneKey;
    if(!transitioned)return;
    let clearOrigin:()=>void=()=>{};
    let observer:MutationObserver|undefined;
    const focusHeading=(target:HTMLElement)=>{
      const origin=lastNavigationInput==='keyboard'?'keyboard':'programmatic';
      target.dataset.focusOrigin=origin;
      clearOrigin=()=>{
        if(target.dataset.focusOrigin===origin)delete target.dataset.focusOrigin;
      };
      target.addEventListener('blur',clearOrigin,{once:true});
      target.focus({preventScroll:true});
    };
    if(heading){
      focusHeading(heading);
    }else{
      observer=new MutationObserver(()=>{
        const delayed=node.querySelector<HTMLElement>('[data-page-heading]');
        if(delayed){
          observer?.disconnect();
          observer=undefined;
          focusHeading(delayed);
        }
      });
      observer.observe(node,{childList:true,subtree:true});
    }
    if(reduced)return()=>{
      observer?.disconnect();
      clearOrigin();
      heading?.removeEventListener('blur',clearOrigin);
    };
    const animation=node.animate(
      [{opacity:0,transform:'translateY(10px)'},{opacity:1,transform:'translateY(0)'}],
      motionTiming('--motion-panel',240)
    );
    animation.onfinish=()=>{
      animation.cancel();
      // Do not leave a transform on the scene after the entrance settles. A
      // persistent transform creates a stacking context and can put anchored
      // date/select popovers behind the mobile navigation.
      node.style.removeProperty('opacity');
      node.style.removeProperty('transform');
    };
    return()=>{
      observer?.disconnect();
      clearOrigin();
      heading?.removeEventListener('blur',clearOrigin);
      animation.cancel();
      node.style.removeProperty('opacity');
      node.style.removeProperty('transform');
    };
  },[sceneKey,reduced]);

  return <div ref={scene} className={`motion-scene ${className}`.trim()} data-motion-scene={sceneKey}>{children}</div>;
}

/** A bounded tab/panel transition. The content is committed immediately; only its entrance moves. */
export function MotionPanel({motionKey,direction=1,axis='horizontal',animateOnMount=false,children,className=''}:{motionKey:string;direction?:1|-1;axis?:'horizontal'|'fade'|'reveal';animateOnMount?:boolean;children:ReactNode;className?:string}){
  const panel=useRef<HTMLDivElement>(null);
  const reduced=useReducedMotion();
  const first=useRef(true);
  useLayoutEffect(()=>{
    const node=panel.current;
    if(!node)return;
    if(first.current){first.current=false;if(!animateOnMount)return;}
    if(reduced)return;
    const keyframes=axis==='reveal'
      ?[{height:'0px',opacity:0,overflow:'clip',transform:'translateY(10px)'},{height:node.scrollHeight+'px',opacity:1,overflow:'clip',transform:'translateY(0)'}]
      :axis==='horizontal'
      ?[{opacity:0,transform:'translateX('+direction*20+'px)'},{opacity:1,transform:'translateX(0)'}]
      :[{opacity:0},{opacity:1}];
    const animation=node.animate(keyframes,motionTiming(axis==='reveal'?'--motion-panel':'--motion-exit',axis==='reveal'?240:180));
    animation.onfinish=()=>{
      animation.cancel();
      node.style.removeProperty('opacity');
      node.style.removeProperty('transform');
    };
    return()=>{
      animation.cancel();
      node.style.removeProperty('opacity');
      node.style.removeProperty('transform');
    };
  },[motionKey,direction,axis,reduced,animateOnMount]);
  return <div ref={panel} className={`motion-panel ${className}`.trim()} data-motion-panel={motionKey}>{children}</div>;
}

/** Moves one selection marker between buttons without changing the button semantics. */
export function SelectionIndicator({active,className='',dataLayout,style,id,role,ariaLabel,children}:{active:string;className?:string;dataLayout?:string;style?:CSSProperties;id?:string;role?:string;ariaLabel?:string;children:ReactNode}){
  const root=useRef<HTMLDivElement>(null);
  const marker=useRef<HTMLSpanElement>(null);
  const placed=useRef('');
  const glidingUntil=useRef(0);
  const reduced=useReducedMotion();

  useLayoutEffect(()=>{
    const container=root.current;
    const indicator=marker.current;
    if(!container||!indicator)return;
    // A row that slides fades only on a side with more to see, so its first and last choices stand clear at the ends.
    const markEdges=()=>{
      const beyond=container.scrollWidth-container.clientWidth;
      container.toggleAttribute('data-more-before',beyond>1&&container.scrollLeft>2);
      container.toggleAttribute('data-more-after',beyond>1&&container.scrollLeft<beyond-2);
    };
    // Only a new choice glides (and a glide under way follows a resize). Opening, resizing and growing
    // text put the marker in place at once.
    const measure=(glide:boolean)=>{
      // Labels that no longer fit side by side turn an even row into one that slides.
      container.removeAttribute('data-tight');
      if(dataLayout&&(container.scrollWidth>container.clientWidth+1||[...container.children].some(child=>child.scrollWidth>child.clientWidth+1)))container.dataset.tight='';
      markEdges();
      const selected=[...container.querySelectorAll<HTMLElement>('[data-selection-key]')]
        .find(element=>element.dataset.selectionKey===active);
      indicator.hidden=!selected;
      if(!selected){placed.current='';return;}
      const width=selected.offsetWidth,height=selected.offsetHeight,left=selected.offsetLeft,top=selected.offsetTop;
      const place=[left,top,width,height].join();
      if(place===placed.current)return;
      const jump=!placed.current||!glide&&performance.now()>glidingUntil.current;
      if(glide&&!jump)glidingUntil.current=performance.now()+motionTiming('--motion-layout',300).duration;
      placed.current=width?place:'';
      if(jump)indicator.style.transition='none';
      indicator.style.width=`${width}px`;
      indicator.style.height=`${height}px`;
      indicator.style.transform=`translate(${left}px,${top}px)`;
      if(jump){void indicator.offsetWidth;indicator.style.transition='';}
      // A row wider than its card brings the choice into view by moving the row alone, never the page.
      if(container.scrollWidth>container.clientWidth+1)
        container.scrollTo({left:left-(container.clientWidth-width)/2,behavior:jump||reduced?'instant':'smooth'});
    };
    measure(true);
    let frame:number|undefined;
    const schedule=()=>{if(frame===undefined)frame=requestAnimationFrame(()=>{frame=undefined;measure(false);});};
    const observer=new ResizeObserver(schedule);
    observer.observe(container);
    window.addEventListener('resize',schedule);
    container.addEventListener('scroll',markEdges,{passive:true});
    return()=>{if(frame!==undefined)cancelAnimationFrame(frame);observer.disconnect();window.removeEventListener('resize',schedule);container.removeEventListener('scroll',markEdges);};
  },[active,reduced,dataLayout]);

  return <div ref={root} id={id} role={role} aria-label={ariaLabel} className={`selection-indicator ${className}`.trim()} data-layout={dataLayout} data-motion-reduced={reduced||undefined} style={style}>
    <span ref={marker} className="selection-indicator-marker" aria-hidden="true"/>
    {children}
  </div>;
}
