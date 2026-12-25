import './scan-overlay.css';

/**
 * "Scanning" treatment laid over a picked image while an AI response is pending: a light that travels the
 * photo, or one that steps down a label like a finger under its rows. Renders nothing when inactive, so it
 * disappears the moment the response or an error arrives. The parent must be `position: relative`; the
 * overlay never intercepts pointer input. Under reduced motion it holds still as brackets and a badge.
 */
export function ScanOverlay({active, reading = false, label = 'Scanning'}: {active: boolean; reading?: boolean; label?: string}) {
  if (!active) return null;
  return <div className="scan-overlay" data-scan-overlay data-reading={reading || undefined}>
    <span className="scan-overlay-sweep" aria-hidden="true" />
    {!reading && <span className="scan-overlay-points" aria-hidden="true"><i /><i /><i /><i /></span>}
    <span className="scan-overlay-frame" aria-hidden="true"><i /><i /><i /><i /></span>
    <span className="scan-overlay-badge" role="status">{label}…</span>
  </div>;
}
