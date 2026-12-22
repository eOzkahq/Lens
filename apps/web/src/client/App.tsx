import { useState } from 'react'
import { Activity, AlertTriangle, Eye, FileText, GitPullRequest, ShieldCheck } from 'lucide-react'
import type { AccountAnalysis, RepoScanResult, TextAnalysisResult } from '@eozkahq/lens-engine'

type Mode = 'user' | 'repo' | 'text'

function scoreColor(score: number): string {
  if (score >= 62) return 'var(--automation)'
  if (score >= 32) return 'var(--mixed)'
  return 'var(--organic)'
}

export function App() {
  const [mode, setMode] = useState<Mode>('user')
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [userResult, setUserResult] = useState<AccountAnalysis | null>(null)
  const [repoResult, setRepoResult] = useState<RepoScanResult | null>(null)
  const [textInput, setTextInput] = useState('')
  const [textResult, setTextResult] = useState<TextAnalysisResult | null>(null)

  async function runScan(e?: React.FormEvent) {
    e?.preventDefault()
    const clean = query.trim()
    if (!clean) return
    setLoading(true)
    setError(null)
    try {
      if (mode === 'user') {
        const res = await fetch(`/api/user/${encodeURIComponent(clean)}`)
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'User scan failed')
        setUserResult(data)
        setRepoResult(null)
      } else {
        const [owner, repo] = clean.split('/')
        if (!owner || !repo) throw new Error('Enter repository as owner/repo')
        const res = await fetch(
          `/api/repo/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
        )
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'Repo scan failed')
        setRepoResult(data)
        setUserResult(null)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed')
    } finally {
      setLoading(false)
    }
  }

  async function loadDemo(kind: 'organic' | 'automation' | 'shifted') {
    setMode('user')
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/demo/${kind}`)
      const data = await res.json()
      setUserResult(data)
      setRepoResult(null)
    } catch {
      setError('Failed to load demo profile')
    } finally {
      setLoading(false)
    }
  }

  async function analyzeTextBody(e: React.FormEvent) {
    e.preventDefault()
    if (!textInput.trim()) return
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: textInput }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Text analysis failed')
      setTextResult(data)
      setUserResult(null)
      setRepoResult(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="container">
      <header className="header">
        <div className="brand">
          <Eye size={26} color="#38bdf8" />
          <div>
            <h1>eozkahq / lens</h1>
            <span>Explainable automation signals & behavioral shift detection</span>
          </div>
        </div>
        <div className="tabs">
          <button
            className={`tab ${mode === 'user' ? 'active' : ''}`}
            onClick={() => setMode('user')}
            type="button"
          >
            User Scan
          </button>
          <button
            className={`tab ${mode === 'repo' ? 'active' : ''}`}
            onClick={() => setMode('repo')}
            type="button"
          >
            Repo PR Scan
          </button>
          <button
            className={`tab ${mode === 'text' ? 'active' : ''}`}
            onClick={() => setMode('text')}
            type="button"
          >
            PR Text Scan
          </button>
        </div>
      </header>

      {mode !== 'text' ? (
        <form className="search-bar" onSubmit={runScan}>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              mode === 'user'
                ? 'GitHub username (e.g. torvalds)'
                : 'Repository slug (e.g. eozkahq/kelvin)'
            }
          />
          <button disabled={loading} type="submit">
            {loading ? 'Scanning...' : 'Scan'}
          </button>
        </form>
      ) : (
        <form onSubmit={analyzeTextBody} style={{ marginBottom: '1rem' }}>
          <textarea
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            rows={5}
            placeholder="Paste a PR description to check for AI/automated writing patterns..."
            style={{
              width: '100%',
              background: 'var(--surface)',
              border: '1px solid var(--border)',
              color: 'var(--text)',
              padding: '0.75rem 1rem',
              borderRadius: '10px',
              marginBottom: '0.6rem',
              fontFamily: 'inherit',
            }}
          />
          <button className="demo-btn" style={{ background: 'var(--accent)', color: '#04111b', fontWeight: 600 }} disabled={loading} type="submit">
            {loading ? 'Analyzing...' : 'Analyze PR Text'}
          </button>
        </form>
      )}

      <div className="demo-row">
        <span>Offline demo profiles:</span>
        <button className="demo-btn" onClick={() => loadDemo('organic')} type="button">
          Organic Dev
        </button>
        <button className="demo-btn" onClick={() => loadDemo('automation')} type="button">
          Spray Bot
        </button>
        <button className="demo-btn" onClick={() => loadDemo('shifted')} type="button">
          Shifted Contributor
        </button>
      </div>

      {error && <div className="error">{error}</div>}

      {textResult && (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
            <div>
              <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <FileText size={20} /> PR Text Analysis
              </h2>
              <p style={{ color: 'var(--muted)', margin: '0.35rem 0 0' }}>
                {textResult.wordCount} words · Confidence {Math.round(textResult.confidence * 100)}%
              </p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <span className={`badge badge-${textResult.classification}`}>
                {textResult.classification}
              </span>
              <strong style={{ fontSize: '1.4rem', color: scoreColor(textResult.score) }}>
                {textResult.score}/100
              </strong>
            </div>
          </div>
          <p style={{ marginTop: '0.75rem' }}>{textResult.summary}</p>
          {textResult.signals.length > 0 && (
            <ul style={{ margin: '0.5rem 0 0', paddingLeft: '1.25rem', color: 'var(--muted)' }}>
              {textResult.signals.map((hit) => (
                <li key={hit.id}>
                  <strong style={{ color: 'var(--text)' }}>{hit.name}</strong> (+{hit.score}): {hit.evidence}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {userResult && (
        <div>
          <div className="card" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <h2 style={{ margin: 0 }}>@{userResult.username}</h2>
                <span className={`badge badge-${userResult.classification}`}>
                  {userResult.classification}
                </span>
              </div>
              <p style={{ color: 'var(--muted)', margin: '0.4rem 0 0' }}>
                {userResult.eventCount} public events across {userResult.activeDays} active day(s) · Confidence{' '}
                {Math.round(userResult.confidence * 100)}%
              </p>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '2rem', fontWeight: 700, color: scoreColor(userResult.score) }}>
                {userResult.score}
                <span style={{ fontSize: '1rem', color: 'var(--muted)' }}>/100</span>
              </div>
              <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>Automation Index</div>
            </div>
          </div>

          <div className={`shift-banner shift-${userResult.shift.severity}`}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600 }}>
              {userResult.shift.detected ? <AlertTriangle size={18} /> : <ShieldCheck size={18} />}
              <span>
                Shift Monitor: {userResult.shift.severity.toUpperCase()} (
                {userResult.shift.delta >= 0 ? '+' : ''}
                {userResult.shift.delta} pts)
              </span>
            </div>
            <p style={{ margin: '0.35rem 0 0', fontSize: '0.9rem' }}>{userResult.shift.summary}</p>
            {userResult.shift.shiftedSignals.length > 0 && (
              <div style={{ marginTop: '0.5rem', fontSize: '0.82rem', color: 'var(--muted)' }}>
                Top drifted signals:{' '}
                {userResult.shift.shiftedSignals
                  .map((s) => `${s.name} (${s.baselineScore} → ${s.recentScore})`)
                  .join(' · ')}
              </div>
            )}
          </div>

          <div className="grid-2">
            {userResult.signals.map((sig) => (
              <div className="card" key={sig.id} style={{ marginBottom: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>{sig.name}</strong>
                  <span style={{ fontWeight: 700, color: scoreColor(sig.score) }}>{sig.score}/100</span>
                </div>
                <div className="bar-track">
                  <div
                    className="bar-fill"
                    style={{ width: `${sig.score}%`, background: scoreColor(sig.score) }}
                  />
                </div>
                <div style={{ fontSize: '0.8rem', color: 'var(--muted)', marginBottom: '0.35rem' }}>
                  Observed: <code>{sig.rawMetric}</code> {sig.unit} · Weight {Math.round(sig.weight * 100)}%
                </div>
                <div style={{ fontSize: '0.88rem' }}>{sig.explanation}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {repoResult && (
        <div>
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem' }}>
              <div>
                <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <GitPullRequest size={20} /> {repoResult.owner}/{repoResult.repo}
                </h2>
                <p style={{ color: 'var(--muted)', margin: '0.35rem 0 0' }}>
                  {repoResult.totalPrs} recent pull requests analyzed
                </p>
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                <span className="badge badge-organic">Organic {repoResult.distribution.organic}</span>
                <span className="badge badge-mixed">Mixed {repoResult.distribution.mixed}</span>
                <span className="badge badge-automation">Auto {repoResult.distribution.automation}</span>
              </div>
            </div>
          </div>

          <div className={`shift-banner shift-${repoResult.shiftAlert.severity}`}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600 }}>
              <Activity size={18} />
              <span>Repo Shift: {repoResult.shiftAlert.severity.toUpperCase()}</span>
            </div>
            <p style={{ margin: '0.35rem 0 0', fontSize: '0.9rem' }}>{repoResult.shiftAlert.summary}</p>
          </div>

          <div className="card">
            <table>
              <thead>
                <tr>
                  <th>PR</th>
                  <th>Author</th>
                  <th>Classification</th>
                  <th>Score</th>
                  <th>Shift</th>
                </tr>
              </thead>
              <tbody>
                {repoResult.pullRequests.map((pr) => (
                  <tr key={pr.number}>
                    <td>
                      <a href={pr.url} target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }}>
                        #{pr.number}
                      </a>{' '}
                      {pr.title}
                    </td>
                    <td>@{pr.author.login}</td>
                    <td>
                      <span className={`badge badge-${pr.analysis.classification}`}>
                        {pr.analysis.classification}
                      </span>
                    </td>
                    <td>{pr.analysis.score}/100</td>
                    <td>
                      {pr.analysis.shiftDetected
                        ? `${pr.analysis.shiftSeverity.toUpperCase()} (+${pr.analysis.shiftDelta})`
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
