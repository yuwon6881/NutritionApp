import {useCallback,useEffect,useId,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {TriangleAlert,X} from 'lucide-react';
import {Button} from './Button';
import {modalStack,readState,stepBack,whenHistoryRests,withModalEntry} from '../../lib/appHistory';
import {isEditable} from '../../lib/virtualKeyboard';
import {ModalBackSlot,ModalLeave,ModalMark,type ModalTone} from './modalParts';
import {useModalSurface} from './useModalSurface';

/** Matches the closing keyframes in dialogs.css. */
const CLOSE_MS=200;

export type ModalWidth='sm'|'md'|'lg'|'xl';

export interface ModalProps {
  open:boolean;
  onClose:()=>void;
  onCancel?:()=>void;
  onDiscard?:(source:'close'|'cancel')=>void;
  title:string;
  description?:string;
  ariaDescribedBy?:string;
  headerActions?:ReactNode;
  dirty?:boolean;
  width?:ModalWidth;
  closeLabel?:string;
  restoreFocus?:HTMLElement|null;
  preventDismiss?:boolean;
  hideCloseButton?:boolean;
  keepMounted?:boolean;
  /** Heads a short confirmation: the mark, then the question, then its two answers. */
  mark?:ReactNode;
  tone?:ModalTone;
  /** Fires once after the close transition has completed. */
  onCloseComplete?:()=>void;
  /** Fires once the closing dialog has left browser history, a few frames into its exit: from then on another dialog may open over it. */
  onLeft?:()=>void;
  className?:string;
  children:ReactNode;
}

function focusable(root:HTMLElement){
  return [...root.querySelectorAll<HTMLElement>([
    'button:not([disabled]):not([tabindex="-1"])',
    'input:not([disabled]):not([type="hidden"]):not([tabindex="-1"])',
    'select:not([disabled]):not([tabindex="-1"])',
    'textarea:not([disabled]):not([tabindex="-1"])',
    '[href]:not([tabindex="-1"])',
    '[tabindex]:not([tabindex="-1"])',
  ].join(','))].filter(element=>element.getClientRects().length>0);
}

export function Modal({
  open,
  onClose,
  onCancel,
  onDiscard,
  title,
  description,
  ariaDescribedBy,
  headerActions,
  dirty=false,
  width='md',
  closeLabel='Close dialog',
  restoreFocus,
  preventDismiss=false,
  hideCloseButton=false,
  keepMounted=false,
  mark,
  tone='danger',
  onCloseComplete,
  onLeft,
  className='',
  children,
}:ModalProps){
  const dialog=useRef<HTMLDialogElement>(null);
  const surface=useRef<HTMLDivElement>(null);
  const [backSlot,setBackSlot]=useState<HTMLElement|null>(null);
  const backdropPointer=useRef<number|null>(null);
  const backdropClick=useRef(false);
  const previousFocus=useRef<HTMLElement|null>(null);
  const keepEditing=useRef<HTMLButtonElement>(null);
  const confirmation=useRef<HTMLDivElement>(null);
  const confirmationOrigin=useRef<HTMLElement|null>(null);
  const lastEditorFocus=useRef<HTMLElement|null>(null);
  const wasConfirming=useRef(false);
  const onCloseCompleteRef=useRef(onCloseComplete);
  const onLeftRef=useRef(onLeft);
  const titleId=useId();
  const descriptionId=useId();
  const historyToken=useId();
  const [present,setPresent]=useState(open);
  const [phase,setPhase]=useState<'opening'|'open'|'closing'|'closed'>(open?'open':'closed');
  const [confirming,setConfirming]=useState(false);
  const reduceMotion=typeof window!=='undefined'&&window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const onCloseRef=useRef(onClose);
  const onCancelRef=useRef(onCancel);
  const onDiscardRef=useRef(onDiscard);
  const dismissSourceRef=useRef<'close'|'cancel'>('close');
  const requestCloseRef=useRef<(source?:'close'|'cancel')=>void>(()=>{});
  const historyEntry=useRef(false);

  useEffect(()=>{onCloseCompleteRef.current=onCloseComplete;onLeftRef.current=onLeft;},[onCloseComplete,onLeft]);
  useEffect(()=>{onCloseRef.current=onClose;},[onClose]);
  useEffect(()=>{onCancelRef.current=onCancel;},[onCancel]);
  useEffect(()=>{onDiscardRef.current=onDiscard;},[onDiscard]);

  useEffect(()=>{
    if(open){
      if(!present){setPresent(true);return;}
      previousFocus.current=restoreFocus??(document.activeElement instanceof HTMLElement?document.activeElement:null);
      backdropPointer.current=null;backdropClick.current=false;
      dialog.current?.removeAttribute('data-modal-dismiss-intent');
      setPresent(true);setConfirming(false);setPhase('opening');
      const frame=window.requestAnimationFrame(()=>{
        const element=dialog.current;
        if(!element)return;
        if(!element.open){
          try{element.showModal();}catch{element.setAttribute('open','');/* Keep the controlled surface visible if a browser closes the native dialog during a fast route change. */}
        }
        setPhase('open');
        const autofocusElement=element.querySelector<HTMLElement>('[data-modal-autofocus]');
        const nonEditable=focusable(element).find(item=>!isEditable(item));
        const hasFinePointer=typeof window!=='undefined'&&window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;
        const target=(autofocusElement&&(!isEditable(autofocusElement)||hasFinePointer))
          ? autofocusElement
          : (nonEditable??element);
        lastEditorFocus.current=target;
        target.focus({preventScroll:true});
      });
      return()=>window.cancelAnimationFrame(frame);
    }
    if(!present)return;
    setPhase('closing');
    if(document.activeElement instanceof HTMLElement&&dialog.current?.contains(document.activeElement)){
      document.activeElement.blur();
    }
    const timer=window.setTimeout(()=>{
      dialog.current?.close();
      setPresent(false);setConfirming(false);setPhase('closed');
      const target=previousFocus.current;
      const complete=()=>onCloseCompleteRef.current?.();
      if(target?.isConnected){
        window.requestAnimationFrame(()=>{
          target.focus({preventScroll:true});
          complete();
        });
      }else complete();
    },reduceMotion?0:CLOSE_MS);
    return()=>window.clearTimeout(timer);
  },[open,present,restoreFocus,reduceMotion]);

  useEffect(()=>{
    if(confirming){
      wasConfirming.current=true;
      const frame=window.requestAnimationFrame(()=>keepEditing.current?.focus({preventScroll:true}));
      return()=>window.cancelAnimationFrame(frame);
    }
    if(wasConfirming.current){
      wasConfirming.current=false;
      const target=confirmationOrigin.current
        ??(lastEditorFocus.current?.isConnected?lastEditorFocus.current:null)
        ??dialog.current?.querySelector<HTMLElement>('[data-modal-autofocus]')
        ??(dialog.current?.querySelector<HTMLElement>('.modal-body')?focusable(dialog.current.querySelector<HTMLElement>('.modal-body')!)[0]:null);
      confirmationOrigin.current=null;
      if(target?.isConnected){
        window.requestAnimationFrame(()=>target.focus({preventScroll:true}));
      }
    }
  },[confirming]);

  const clearDismissIntent=useCallback(()=>dialog.current?.removeAttribute('data-modal-dismiss-intent'),[]);
  const keepEditingAction=useCallback(()=>{
    clearDismissIntent();
    setConfirming(false);
  },[clearDismissIntent]);

  const requestClose=useCallback((source:'close'|'cancel'='close')=>{
    dismissSourceRef.current=source;
    if(dirty){
      const active=document.activeElement instanceof HTMLElement?document.activeElement:null;
      const isDismissControl=active?.closest('[data-modal-dismiss]')||active===dialog.current;
      const origin=(!isDismissControl&&active&&dialog.current?.contains(active))
        ? active
        : (lastEditorFocus.current?.isConnected
            ? lastEditorFocus.current
            : (dialog.current?.querySelector<HTMLElement>('[data-modal-autofocus]')??(dialog.current?.querySelector<HTMLElement>('.modal-body')?focusable(dialog.current.querySelector<HTMLElement>('.modal-body')!)[0]:undefined)));
      confirmationOrigin.current=origin??null;
      if(document.activeElement instanceof HTMLElement&&dialog.current?.contains(document.activeElement)){
        document.activeElement.blur();
      }
      setConfirming(true);
      return;
    }
    if(source==='cancel'&&onCancelRef.current){
      onCancelRef.current();
    }else{
      onClose();
    }
  },[dirty,onClose]);

  requestCloseRef.current=requestClose;
  const leaveStep=useCallback(()=>requestCloseRef.current('cancel'),[]);
  useModalSurface({surface,present,open,canDismiss:!dirty,onDismiss:preventDismiss||confirming?undefined:()=>requestClose('close')});

  // A standalone PWA still receives Android/browser back as a history event.
  // Keep one in-app history entry per open modal so Back dismisses the active
  // surface instead of navigating away from the diary. Dirty and protected
  // dialogs immediately restore their entry and retain their existing close
  // rules.
  useEffect(()=>{
    if(!open||typeof window==='undefined'||historyEntry.current)return;
    return whenHistoryRests(()=>{
      window.history.pushState(withModalEntry(readState(window.history),historyToken),'');
      historyEntry.current=true;
    });
  },[historyToken,open]);

  // Kept separate from the push so a dirty or protected change re-subscribes
  // without pushing a second entry.
  useEffect(()=>{
    if(!open||typeof window==='undefined')return;
    const onPopState=()=>{
      // An entry left by a nested surface still lists this dialog; only leaving
      // this dialog's own entry is Back for it.
      if(!historyEntry.current||modalStack(readState(window.history)).includes(historyToken))return;
      if(preventDismiss||dirty){
        window.history.pushState(withModalEntry(readState(window.history),historyToken),'');
        if(!preventDismiss)requestCloseRef.current('cancel');
        return;
      }
      historyEntry.current=false;
      onCloseRef.current();
    };
    window.addEventListener('popstate',onPopState);
    return()=>window.removeEventListener('popstate',onPopState);
  },[dirty,historyToken,open,preventDismiss]);

  // A layout effect runs before any effect of a dialog that opens in the same update, so that one waits for this entry to leave.
  useLayoutEffect(()=>{
    if(open||typeof window==='undefined'||!historyEntry.current)return;
    historyEntry.current=false;
    stepBack();
    return whenHistoryRests(()=>onLeftRef.current?.());
  },[open]);

  // A dialog unmounted while open (rendered behind a condition) never runs its
  // close path. Remove its entry so a later Back does not land on it. A guard of its
  // own above that entry leaves in the same update, one step for each.
  useEffect(()=>()=>{
    if(typeof window==='undefined'||!historyEntry.current)return;
    historyEntry.current=false;
    if(modalStack(readState(window.history)).includes(historyToken))stepBack();
  },[historyToken]);

  const onKeyDown=(event:React.KeyboardEvent<HTMLDialogElement>)=>{
    if(confirming&&event.key==='Escape'){
      event.preventDefault();
      event.stopPropagation();
      keepEditingAction();
      return;
    }
    if(event.key!=='Tab')return;
    const items=focusable(confirming?confirmation.current??event.currentTarget:event.currentTarget);
    if(!items.length){event.preventDefault();event.currentTarget.focus();return;}
    const first=items[0];const last=items[items.length-1];
    if(document.activeElement===event.currentTarget){
      event.preventDefault();
      if(event.shiftKey)last.focus();
      else first.focus();
      return;
    }
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  };

  if(!present&&!keepMounted)return null;
  return <dialog
    ref={dialog}
    hidden={!present}
    tabIndex={-1}
    style={{outline:'none'}}
    className={`modal-shell modal-width-${width} modal-${phase} ${mark?'modal-confirm':''} ${className}`.trim()}
    aria-labelledby={titleId}
    aria-describedby={ariaDescribedBy ?? (description ? descriptionId : undefined)}
    onCancel={event=>{
      if(event.target!==event.currentTarget){event.stopPropagation();return;}
      event.preventDefault();if(confirming)keepEditingAction();else if(!preventDismiss)requestClose('cancel');
    }}
    onPointerDownCapture={event=>{
      backdropPointer.current=null;backdropClick.current=false;clearDismissIntent();
      if(confirming||preventDismiss||!event.isPrimary||event.button!==0)return;
      const target=event.target;
      if(target===event.currentTarget)backdropPointer.current=event.pointerId;
      if(target instanceof Element&&(target===event.currentTarget||target.closest('[data-modal-dismiss]')))
        dialog.current?.setAttribute('data-modal-dismiss-intent','true');
    }}
    onPointerUpCapture={event=>{
      backdropClick.current=backdropPointer.current===event.pointerId&&event.target===event.currentTarget;
      backdropPointer.current=null;
      if(!backdropClick.current)clearDismissIntent();
    }}
    onPointerCancel={()=>{backdropPointer.current=null;backdropClick.current=false;clearDismissIntent();}}
    onFocusCapture={event=>{
      if(confirming)return;
      const target=event.target;
      if(target instanceof HTMLElement&&target!==event.currentTarget&&!target.closest('[data-modal-dismiss]')&&!confirmation.current?.contains(target))
        lastEditorFocus.current=target;
    }}
    onKeyDown={onKeyDown}
    onClick={event=>{
      if(confirming||preventDismiss)return;
      // A keyboard-activated button can bubble a synthetic click with no useful
      // pointer coordinates. Only the dialog backdrop itself dismisses here;
      // controls inside the surface own their click actions.
      const dismiss=backdropClick.current&&event.target===event.currentTarget;
      backdropClick.current=false;clearDismissIntent();
      if(dismiss)requestClose('close');
    }}
  >
    <div ref={surface} className="modal-surface">
      <div className={`modal-content ${confirming||phase==='closing'?'modal-content-inert':''}`} inert={confirming||phase==='closing'||undefined}>
        <header className="modal-header">
          <span ref={setBackSlot} className="modal-back-slot"/>
          {mark&&<ModalMark tone={tone}>{mark}</ModalMark>}
          <div className="modal-heading">
            <h2 id={titleId} tabIndex={-1}>{title}</h2>
            {description&&<p id={descriptionId}>{description}</p>}
          </div>
          {headerActions&&<div className="modal-header-actions">{headerActions}</div>}
          {!hideCloseButton&&<Button data-modal-dismiss variant="tertiary" size="icon" className="modal-round-button" aria-label={closeLabel} onClick={()=>requestClose('close')}><X size={19} aria-hidden="true"/></Button>}
        </header>
        <div className="modal-body"><ModalBackSlot.Provider value={backSlot}><ModalLeave.Provider value={leaveStep}>{children}</ModalLeave.Provider></ModalBackSlot.Provider></div>
      </div>
      {confirming&&<div ref={confirmation} className="modal-confirmation-layer">
        <div className="modal-confirmation" role="alertdialog" aria-modal="true" aria-labelledby={`${titleId}-confirm-title`} aria-describedby={`${titleId}-confirm-description`}>
          <ModalMark tone="danger"><TriangleAlert size={20}/></ModalMark>
          <div>
            <h3 id={`${titleId}-confirm-title`}>Discard changes?</h3>
            <p id={`${titleId}-confirm-description`}>Your entered values will be lost.</p>
          </div>
          <div className="modal-confirmation-actions">
            <Button ref={keepEditing} onClick={keepEditingAction}>Keep editing</Button>
            <Button variant="destructive" onClick={()=>{const source=dismissSourceRef.current;clearDismissIntent();confirmationOrigin.current=null;wasConfirming.current=false;setConfirming(false);if(onDiscardRef.current)onDiscardRef.current(source);else if(source==='cancel'&&onCancelRef.current)onCancelRef.current();else onClose();}}>Discard changes</Button>
          </div>
        </div>
      </div>}
    </div>
  </dialog>;
}
