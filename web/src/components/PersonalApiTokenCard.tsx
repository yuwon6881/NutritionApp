import { useState, type ComponentType } from 'react';
import { KeyRound } from 'lucide-react';
import { Button } from './ui/Button';
import { CardFeedback } from './ui/CardFeedback';
import './PersonalApiTokens.css';

export function PersonalApiTokenCard() {
  const [Manager, setManager] = useState<ComponentType | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  // The manager is loaded on demand so Settings does not pay for it on every visit.
  async function openManager() {
    setLoading(true);
    setLoadFailed(false);
    try {
      const module = await import('./PersonalApiTokens');
      setManager(() => module.PersonalApiTokens);
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <article className="panel integration-card personal-api-tokens" aria-labelledby="personal-api-tokens-title">
      <header className="integration-card-header">
        <span className="integration-logo" aria-hidden="true"><KeyRound size={20} /></span>
        <div className="integration-card-title">
          <h3 id="personal-api-tokens-title">Personal API tokens</h3>
          <p>Let your own AI agent read your diary and nutrition progress. Tokens are read-only.</p>
        </div>
      </header>
      {loadFailed && <CardFeedback message="Could not open token management. Check your connection and try again." action={{ label: 'Try again', onClick: () => void openManager() }} />}
      {Manager ? <Manager /> : !loadFailed && (
        <div className="personal-token-actions personal-token-open">
          <Button disabled={loading} onClick={() => void openManager()}>
            {loading ? 'Opening…' : 'Manage tokens'}
          </Button>
        </div>
      )}
    </article>
  );
}
