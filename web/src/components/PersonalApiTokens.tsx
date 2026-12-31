import { useEffect, useState, type FormEvent } from 'react'
import { Check, Copy, Plus } from 'lucide-react'
import { Button } from './ui/Button'
import { CardFeedback } from './ui/CardFeedback'
import { Field } from './ui/Field'
import { Select } from './ui/Select'
import { SkeletonBlock, SkeletonRegion } from './ui/Skeleton'
import { api } from '../lib/api'

interface TokenSummary {
  id: string
  name: string
  createdAt: string
  expiresAt: string | null
  lastUsedAt: string | null
}
interface CreatedToken extends TokenSummary {
  secret: string
}
const tokenPath = '/personal-api-tokens'
const specificationPath = '/api/personal-api/openapi.json'
const expiryOptions = [
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
  { value: '365', label: '1 year' },
  { value: 'never', label: 'Never' },
]
const dateLabel = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value))

export function PersonalApiTokens() {
  const [tokens, setTokens] = useState<TokenSummary[] | null>(null)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [name, setName] = useState('')
  const [expiry, setExpiry] = useState('90')
  const [composing, setComposing] = useState(false)
  const [created, setCreated] = useState<CreatedToken | null>(null)
  const [busy, setBusy] = useState(false)
  const [pendingRevoke, setPendingRevoke] = useState<string | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    api<TokenSummary[]>(tokenPath, undefined, 'GET', { signal: controller.signal })
      .then(list => { if (!controller.signal.aborted) setTokens(list) })
      .catch(() => { if (!controller.signal.aborted) setError('Could not load personal API tokens.') })
    return () => controller.abort()
  }, [loadAttempt])

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !name.trim()) return
    setBusy(true)
    setError('')
    const input = { name: name.trim(), expiresInDays: expiry === 'never' ? null : Number(expiry) }
    try {
      const token = await api<CreatedToken>(tokenPath, input, 'POST')
      const { secret, ...summary } = token
      setTokens(current => [summary, ...(current ?? [])])
      setCreated({ ...summary, secret })
      setName('')
      setComposing(false)
    } catch (ex) {
      setError(ex instanceof Error ? ex.message : 'Could not create the token.')
    } finally {
      setBusy(false)
    }
  }

  async function revoke(id: string) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await api<void>(tokenPath + '/' + id, undefined, 'DELETE')
      setTokens(current => current?.filter(token => token.id !== id) ?? [])
      setCreated(current => current?.id === id ? null : current)
      setPendingRevoke(null)
    } catch (ex) {
      setError(ex instanceof Error ? ex.message : 'Could not revoke the token.')
    } finally {
      setBusy(false)
    }
  }

  const showForm = tokens !== null && !created && (composing || tokens.length === 0)

  return (
    <div className="personal-token-content">
      {error && <CardFeedback message={error} action={tokens === null ? { label: 'Try again', onClick: () => { setError(''); setLoadAttempt(value => value + 1) } } : undefined} />}
      {tokens === null && !error && <SkeletonRegion label="Loading tokens" className="personal-token-loading"><SkeletonBlock height={64} radius={14} /><SkeletonBlock height={44} radius={12} /></SkeletonRegion>}
      {created && (
        <section className="personal-token-created" aria-label="New token">
          <CardFeedback tone="success" title={'“' + created.name + '” is ready'} message="Copy the token now. It is shown only once; if you lose it, revoke it and create another." />
          <CopyField label="Token" value={created.secret} />
          <CopyField label="API specification link" value={new URL(specificationPath, window.location.href).href} />
          <div className="personal-token-actions">
            <Button variant="primary" onClick={() => setCreated(null)}>Done</Button>
          </div>
        </section>
      )}
      {tokens && tokens.length > 0 && <ul className="personal-token-list" aria-label="Active tokens">
        {tokens.map(token => <li key={token.id} className="personal-token-row">
          <div className="personal-token-meta">
            <div className="personal-token-name">
              <strong>{token.name}</strong>
              <span className="status-badge">Read only</span>
            </div>
            <span>{token.expiresAt ? 'Expires ' + dateLabel(token.expiresAt) : 'Never expires'} · {token.lastUsedAt ? 'Last used ' + dateLabel(token.lastUsedAt) : 'Not used yet'}</span>
          </div>
          {pendingRevoke === token.id ? (
            <div className="personal-token-actions">
              <Button size="sm" disabled={busy} onClick={() => setPendingRevoke(null)}>Keep</Button>
              <Button size="sm" variant="destructive" disabled={busy} onClick={() => void revoke(token.id)} aria-label={'Confirm revoke ' + token.name}>Revoke</Button>
            </div>
          ) : (
            <Button size="sm" disabled={busy || pendingRevoke !== null} onClick={() => setPendingRevoke(token.id)} aria-label={'Revoke ' + token.name}>Revoke</Button>
          )}
        </li>)}
      </ul>}
      {showForm && (
        <form onSubmit={create} autoComplete="off" className="personal-token-form" aria-label="New token">
          <div className="personal-token-fields">
            <Field label="Token name" missing="Name this token." value={name} onChange={event => setName(event.target.value)} maxLength={80} placeholder="e.g. Muse" required />
            <Select label="Expires after" value={expiry} onChange={setExpiry} options={expiryOptions} />
          </div>
          <div className="personal-token-actions">
            {tokens.length > 0 && <Button onClick={() => setComposing(false)}>Cancel</Button>}
            <Button type="submit" variant="primary" disabled={busy || !name.trim()}>Create token</Button>
          </div>
        </form>
      )}
      {tokens && tokens.length > 0 && !showForm && !created && (
        <div className="personal-token-actions">
          <Button onClick={() => setComposing(true)}><Plus size={16} aria-hidden="true" /> New token</Button>
        </div>
      )}
    </div>
  )
}

function CopyField({ label, value }: { label: string; value: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  useEffect(() => {
    if (state === 'idle') return
    const timer = window.setTimeout(() => setState('idle'), 2000)
    return () => window.clearTimeout(timer)
  }, [state])
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setState('copied')
    } catch {
      setState('failed')
    }
  }
  return (
    <div className="personal-token-copy">
      <Field
        label={label}
        value={value}
        readOnly
        spellCheck={false}
        onFocus={event => event.currentTarget.select()}
        hint={state === 'failed' ? 'Copying is blocked here. Select the text and copy it yourself.' : undefined}
        action={(
          <Button size="icon" aria-label={'Copy ' + label.toLowerCase()} onClick={() => void copy()}>
            {state === 'copied' ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
          </Button>
        )}
      />
      <span className="sr-only" role="status">{state === 'copied' ? label + ' copied.' : ''}</span>
    </div>
  )
}
