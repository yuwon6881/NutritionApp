import {createContext,useContext,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {ArrowLeft} from 'lucide-react';
import {Button} from './Button';
import {PageBack} from './PageBack';

/** The leading edge of the nearest dialog's header, or null outside a dialog. */
export const ModalBackSlot=createContext<HTMLElement|null>(null);

/**
 * The way back from an inner step. Inside a dialog it sits in the header beside the title, so a step
 * spends no row of its own on it; elsewhere it is the same round button in place.
 */
export function ModalBack({label='Back',onClick,autoFocus=false}:{label?:string;onClick:()=>void;autoFocus?:boolean}){
  const slot=useContext(ModalBackSlot);
  if(slot)return createPortal(<Button type="button" variant="tertiary" size="icon" className="modal-round-button modal-back" data-modal-autofocus={autoFocus?'':undefined} aria-label={label} onClick={onClick}><ArrowLeft size={19} aria-hidden="true"/></Button>,slot);
  return <div className="editor-back-nav"><PageBack label={label} autoFocus={autoFocus} onClick={onClick}/></div>;
}

export type ModalTone='danger'|'primary'|'success';

/** The mark that heads a confirmation, so what is being asked reads before the words do. */
export function ModalMark({tone,children}:{tone:ModalTone;children:ReactNode}){
  return <span className="modal-mark" data-tone={tone} aria-hidden="true">{children}</span>;
}
