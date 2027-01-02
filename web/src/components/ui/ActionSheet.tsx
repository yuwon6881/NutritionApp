import {useId,useRef,type ReactNode} from 'react';
import {ChevronRight} from 'lucide-react';
import {Button,type ButtonVariant} from './Button';
import {Modal} from './Modal';

export interface ActionSheetOption {
  id: string;
  label: string;
  description?: string;
  icon: ReactNode;
  onClick: () => void;
  variant?: ButtonVariant;
}

export interface ActionSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  options: ActionSheetOption[];
  restoreFocus?: HTMLElement|null;
}

export function ActionSheet({
  isOpen,
  onClose,
  title = 'What would you like to add?',
  subtitle = 'Choose an entry type to update your diary',
  options,
  restoreFocus,
}: ActionSheetProps) {
  const sheetId=useId();
  const pendingAction=useRef<(()=>void)|null>(null);
  const choose=(option:ActionSheetOption)=>{
    pendingAction.current=option.onClick;
    onClose();
  };
  // The choice opens while the sheet is still on its way out, so the tap is answered at once.
  return <Modal open={isOpen} onClose={onClose} onLeft={()=>{
    const action=pendingAction.current;
    pendingAction.current=null;
    action?.();
  }} restoreFocus={restoreFocus} title={title} description={subtitle||undefined} width="sm">
    <div className="action-sheet-options">
      {options.map(option=><Button key={option.id} variant={option.variant??'secondary'} size="lg" className="action-sheet-item" onClick={()=>choose(option)} aria-label={option.label} aria-describedby={option.description?`${sheetId}-${option.id}-desc`:undefined}>
        <span className="action-sheet-item-icon" aria-hidden="true">{option.icon}</span>
        <span className="action-sheet-item-text"><strong>{option.label}</strong>{option.description&&<small id={`${sheetId}-${option.id}-desc`}>{option.description}</small>}</span>
        <ChevronRight size={18} className="action-sheet-item-chevron" aria-hidden="true"/>
      </Button>)}
    </div>
  </Modal>;
}
