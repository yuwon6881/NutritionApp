import { useRef } from 'react';
import { ToastCard } from './ToastCard';
import { useToastSwipe } from './useToastSwipe';

/** A brief message inside a dialog, which the page's own cannot reach. It goes first in its step; the styles place it. */
export function DialogToast({ message, onUndo, onDismiss }: { message: string; onUndo?: () => void; onDismiss: () => void }) {
  const card = useRef<HTMLDivElement>(null);
  const { handlers } = useToastSwipe({ card, shown: message, onDismiss });
  return (
    <div className="dialog-toast">
      <ToastCard ref={card} className="batch-added" message={message} onUndo={onUndo} onDismiss={onDismiss} {...handlers}/>
    </div>
  );
}
