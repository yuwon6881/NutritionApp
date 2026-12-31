import {AlertTriangle, CheckCircle2, ChevronDown, Info} from 'lucide-react';
import {Button} from './Button';
import {WorkingLine} from './WorkingLine';

export type CardFeedbackTone = 'error' | 'warning' | 'success' | 'info';

export function CardFeedback({
  tone = 'error',
  title,
  message,
  detail,
  working = false,
  compact = false,
  action,
  secondaryAction,
}: {
  tone?: CardFeedbackTone;
  title?: string;
  message: string;
  /** Supporting diagnostics, shown only when the person opens the disclosure. */
  detail?: string;
  /** Something under way: the working line along the card's lower edge stands in for the tone's icon. */
  working?: boolean;
  /** Inside a dialog or a form, where the card sits between fields and buttons. */
  compact?: boolean;
  action?: {label: string; onClick: () => void; disabled?: boolean};
  /** A quiet alternative beside the action, such as dismissing the message. */
  secondaryAction?: {label: string; onClick: () => void};
}) {
  const Icon = tone === 'success' ? CheckCircle2 : tone === 'info' ? Info : AlertTriangle;
  const primary = action && (
    <Button type="button" size="sm" variant={tone === 'error' ? 'secondary' : 'tertiary'} onClick={action.onClick} disabled={action.disabled}>
      {action.label}
    </Button>
  );
  return (
    <div className={`card-feedback ${tone}${working ? ' is-working' : ''}${compact ? ' is-compact' : ''}`} role={tone === 'success' || tone === 'info' ? 'status' : 'alert'}>
      {working ? <WorkingLine /> : <span className="card-feedback-icon" aria-hidden="true"><Icon size={18} /></span>}
      <div className="card-feedback-content">
        <div className="card-feedback-copy">
          {title && <strong>{title}</strong>}
          <p>{message}</p>
          {detail && (
            <details className="disclosure card-feedback-detail">
              <summary className="disclosure-trigger">
                <span>Technical detail</span>
                <ChevronDown size={14} className="disclosure-chevron" aria-hidden="true" />
              </summary>
              <p>{detail}</p>
            </details>
          )}
        </div>
        {secondaryAction ? (
          <div className="card-feedback-actions">
            <Button type="button" size="sm" variant="tertiary" onClick={secondaryAction.onClick}>{secondaryAction.label}</Button>
            {primary}
          </div>
        ) : primary}
      </div>
    </div>
  );
}
