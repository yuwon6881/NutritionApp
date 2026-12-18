import {useCallback,useEffect,useId,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Info} from 'lucide-react';
import {Button} from './Button';
import {useDismissablePopover} from './useDismissablePopover';
import {useViewportAlign} from './useViewportAlign';
import './info-hint.css';

export interface InfoHintProps {
  /** Accessible name for the info button and popover. */
  label:string;
  /** Plain-language explanation shown when the person opens the popover. */
  text:string;
}

/**
 * Quiet info button that opens a compact, viewport-clamped explanation popover on click/tap
 * without adding permanent body copy above a chart or card.
 */
export function InfoHint({label,text}:InfoHintProps){
  const [open,setOpen]=useState(false);
  const [position,setPosition]=useState<{left:number;top:number}|null>(null);
  const triggerRef=useRef<HTMLButtonElement>(null);
  const popoverRef=useRef<HTMLDivElement>(null);
  const popoverId=useId();

  const close=useCallback((restoreFocus=false)=>{
    setOpen(false);
    setPosition(null);
    if(restoreFocus)triggerRef.current?.focus();
  },[]);

  const align=useCallback(()=>{
    const anchor=triggerRef.current;
    const popover=popoverRef.current;
    if(!anchor||!popover)return;
    const anchorRect=anchor.getBoundingClientRect();
    const viewportWidth=window.visualViewport?.width??window.innerWidth;
    const viewportHeight=window.visualViewport?.height??window.innerHeight;
    const width=popover.offsetWidth;
    const height=popover.offsetHeight;
    const left=Math.max(12,Math.min(anchorRect.left,viewportWidth-width-12));
    const below=anchorRect.bottom+6;
    const above=anchorRect.top-6-height;
    const top=below+height<=viewportHeight-12||above<12?Math.max(12,below):above;
    setPosition({left,top});
  },[]);

  useViewportAlign(open,align,popoverRef);
  useDismissablePopover(open,[triggerRef,popoverRef],()=>close(false));

  useEffect(()=>{
    if(!open)return;
    const handleKeyDown=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){
        event.preventDefault();
        close(true);
      }
    };
    document.addEventListener('keydown',handleKeyDown);
    return()=>document.removeEventListener('keydown',handleKeyDown);
  },[open,close]);

  // Close when the underlying explanation changes (for example switching chart views).
  useEffect(()=>{setOpen(false);setPosition(null);},[text]);

  return <>
    <Button
      ref={triggerRef}
      variant="tertiary"
      size="icon"
      className="info-hint-trigger"
      aria-label={label}
      aria-expanded={open}
      aria-controls={open?popoverId:undefined}
      onClick={()=>setOpen(was=>!was)}
    >
      <Info size={16} aria-hidden="true"/>
    </Button>
    {open&&createPortal(
      <div
        ref={popoverRef}
        id={popoverId}
        className="info-hint-popover"
        role="region"
        aria-label={label}
        style={{left:position?.left??0,top:position?.top??0,visibility:position?'visible':'hidden'}}
      >
        <p className="info-hint-text">{text}</p>
      </div>,
      document.body
    )}
  </>;
}
