import {createContext,useContext,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {ArrowLeft} from 'lucide-react';
import {Button} from './Button';

/** The leading edge of the nearest dialog's header, or null outside a dialog. */
export const ModalBackSlot=createContext<HTMLElement|null>(null);

/**
 * The way back from an inner step. Inside a dialog it sits in the header beside the title, so a step
 * spends no row of its own on it; elsewhere it stays in place as a labelled button.
 */
export function ModalBack({label='Back',onClick,autoFocus=false}:{label?:string;onClick:()=>void;autoFocus?:boolean}){
  const slot=useContext(ModalBackSlot);
  if(slot)return createPortal(<Button type="button" variant="tertiary" size="icon" className="modal-round-button modal-back" data-modal-autofocus={autoFocus?'':undefined} aria-label={label} onClick={onClick}><ArrowLeft size={19} aria-hidden="true"/></Button>,slot);
  return <div className="editor-back-nav"><Button type="button" variant="tertiary" size="sm" className="subpage-back-button" data-modal-autofocus={autoFocus?'':undefined} onClick={onClick}><ArrowLeft size={16} aria-hidden="true"/>{label}</Button></div>;
}

export type ModalTone='danger'|'primary'|'success';

/** The mark that heads a confirmation, so what is being asked reads before the words do. */
export function ModalMark({tone,children}:{tone:ModalTone;children:ReactNode}){
  return <span className="modal-mark" data-tone={tone} aria-hidden="true">{children}</span>;
}
