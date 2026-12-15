import {AlertTriangle, CheckCircle2, ChevronDown, Info} from 'lucide-react';
import {Button} from './Button';

export type CardFeedbackTone = 'error' | 'warning' | 'success' | 'info';

export function CardFeedback({
  tone = 'error',
  title,
  message,
  detail,
  action,
}: {
  tone?: CardFeedbackTone;
  title?: string;
  message: string;
  /** Supporting diagnostics, shown only when the person opens the disclosure. */
  detail?: string;
  action?: {label: string; onClick: () => void; disabled?: boolean};
}) {
  const Icon = tone === 'success' ? CheckCircle2 : tone === 'info' ? Info : AlertTriangle;
  return (
    <div className={`card-feedback ${tone}`} role={tone === 'success' || tone === 'info' ? 'status' : 'alert'}>
      <span className="card-feedback-icon" aria-hidden="true"><Icon size={18} /></span>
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
        {action && (
          <Button type="button" size="sm" variant={tone === 'error' ? 'secondary' : 'tertiary'} onClick={action.onClick} disabled={action.disabled}>
            {action.label}
          </Button>
        )}
      </div>
    </div>
  );
}
