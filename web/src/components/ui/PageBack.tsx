import type {ReactNode} from 'react';
import {ArrowLeft} from 'lucide-react';
import {Button} from './Button';

/**
 * The way out of an inner page: a round arrow on the title's own line, as in a dialog's header, so it is easy
 * to hit and takes no row of its own. Its name says where it leads.
 */
export function PageBack({label,onClick,autoFocus=false}:{label:string;onClick:()=>void;autoFocus?:boolean}){
  return <Button type="button" variant="tertiary" size="icon" className="page-back" aria-label={label} title={label} data-modal-autofocus={autoFocus?'':undefined} onClick={onClick}><ArrowLeft size={20} aria-hidden="true"/></Button>;
}

/** An inner page's title beside its way back. */
export function PageTitle({back,onBack,children}:{back:string;onBack:()=>void;children:ReactNode}){
  return <div className="subpage-header-title"><PageBack label={back} onClick={onBack}/>{children}</div>;
}
