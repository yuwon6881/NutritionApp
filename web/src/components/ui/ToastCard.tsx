import type { ComponentProps } from 'react';
import { Info, Undo2 } from 'lucide-react';
import { formatToastMessage, MAX_TOAST_MESSAGE_LENGTH } from '../../lib/toastSwipe';
import { Button } from './Button';

type ToastCardProps = Omit<ComponentProps<'div'>, 'children'> & {
  message: string;
  onUndo?: () => void;
  action?: { label: string; run: () => void };
  onDismiss: () => void;
};

/** What every brief message looks like, on the page (`UndoToast`) and inside a dialog, which the page's own cannot reach. */
export function ToastCard({ message, onUndo, action, onDismiss, className = '', ...props }: ToastCardProps) {
  return (
    <div {...props} className={`toast-card ${className}`.trim()} role="status" aria-live="polite">
      <span className="toast-card-icon" aria-hidden="true"><Info size={18}/></span>
      <span className="toast-card-message" title={message.length > MAX_TOAST_MESSAGE_LENGTH ? message : undefined}>
        {formatToastMessage(message)}
      </span>
      {onUndo && <Button variant="secondary" size="sm" className="toast-card-undo" onClick={onUndo}><Undo2 size={16} aria-hidden="true"/>Undo</Button>}
      {action && <Button variant="secondary" size="sm" onClick={action.run}>{action.label}</Button>}
      <Button variant="tertiary" size="icon" aria-label="Dismiss notice" className="toast-card-dismiss" onClick={onDismiss}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M18 6 6 18"/>
          <path d="m6 6 12 12"/>
        </svg>
      </Button>
    </div>
  );
}
