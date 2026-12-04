import { useState, type ComponentType } from 'react';
import { Button } from './ui/Button';
import './PersonalApiTokens.css';

export function PersonalApiTokenCard() {
  const [Manager, setManager] = useState<ComponentType | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [specificationStatus, setSpecificationStatus] = useState('')
  const specificationPath = '/api/personal-api/openapi.json'

  async function copySpecificationUrl() {
    try {
      await navigator.clipboard.writeText(new URL(specificationPath, window.location.href).href)
      setSpecificationStatus('Specification URL copied.')
    } catch {
      setSpecificationStatus('Open the specification and copy the URL from the address bar.')
    }
  }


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
    <article className="panel integration-card personal-api-tokens">
      <h3>Personal API tokens</h3>
      <p>Give a personal agent read-only access to your diary and nutrition progress.</p>
      <div className="personal-token-actions">
        <a href={specificationPath} target="_blank" rel="noreferrer">Agent API specification</a>
        <Button onClick={() => void copySpecificationUrl()}>Copy specification URL</Button>
      </div>
      {specificationStatus && <p role="status">{specificationStatus}</p>}
      {loadFailed && <p role="alert">Could not open token management. Check your connection and try again.</p>}
      {Manager ? <Manager /> : (
        <div className="personal-token-actions">
          <Button disabled={loading} onClick={() => void openManager()}>
            {loading ? 'Opening…' : 'Manage tokens'}
          </Button>
        </div>
      )}
    </article>
  );
}
