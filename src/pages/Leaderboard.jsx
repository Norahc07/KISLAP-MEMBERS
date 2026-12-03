import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Crown, Pencil, Plus, Star, Trash2, Trophy } from 'lucide-react'
import { supabase } from '../supabaseClient'
import { useAuth } from '../context/AuthContext'
import Modal from '../components/Modal'
import { errorMessage } from '../lib/constants'
import { MONTH_NAMES, todayParts } from '../lib/calendar'
import { memberCode } from '../lib/tracker'

const CATEGORIES = ['Outreach', 'Event', 'Meeting', 'Service', 'Bonus', 'Other']

function monthRange(year, month) {
  const pad = (n) => String(n).padStart(2, '0')
  const start = `${year}-${pad(month)}-01`
  const next = new Date(year, month, 1)
  const end = `${next.getFullYear()}-${pad(next.getMonth() + 1)}-01`
  return { start, end }
}

function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '?'
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}

function pointsLabel(value) {
  const n = Number(value) || 0
  return `${n} pt${Math.abs(n) === 1 ? '' : 's'}`
}

function PodiumCard({ row, place, mine }) {
  return (
    <div className={`lb-podium-card place-${place}${mine ? ' is-me' : ''}`}>
      <div className="lb-podium-medal">{place === 1 ? <Crown size={20} /> : <Star size={18} />}</div>
      <div className="lb-avatar">{initials(row.full_name)}</div>
      <strong className="lb-podium-name">{row.full_name}</strong>
      <span className="muted small">{memberCode(row.member_no)}</span>
      <span className="lb-podium-points">{pointsLabel(row.total_points)}</span>
      <span className="lb-podium-rank">#{row.rank}</span>
    </div>
  )
}

export default function Leaderboard() {
  const { profile, canDo } = useAuth()
  const today = todayParts()
  const [view, setView] = useState('month')
  const [cursor, setCursor] = useState({ year: today.year, month: today.month })
  const [rows, setRows] = useState([])
  const [history, setHistory] = useState([])
  const [members, setMembers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editing, setEditing] = useState(null) // null | 'new' | entry
  const [reload, setReload] = useState(0)

  const canAward = canDo('leaderboard_award')
  const canEditDelete = canDo('leaderboard_edit_delete')
  const canManage = canAward || canEditDelete
  const { year, month } = cursor
  const isCurrentMonth = year === today.year && month === today.month
  const isFinishedMonth = year < today.year || (year === today.year && month < today.month)

  useEffect(() => {
    let live = true
    async function load() {
      setLoading(true)
      setError('')
      const rankingRequest =
        view === 'all'
          ? supabase.rpc('leaderboard_all_time')
          : supabase.rpc('leaderboard_for_month', { p_year: year, p_month: month })
      const { start, end } = monthRange(year, month)
      const historyRequest = canManage
        ? supabase
            .from('volunteer_points')
            .select('*')
            .gte('awarded_on', start)
            .lt('awarded_on', end)
            .order('awarded_on', { ascending: false })
            .order('created_at', { ascending: false })
        : Promise.resolve({ data: [], error: null })

      const [ranking, hist] = await Promise.all([rankingRequest, historyRequest])
      if (!live) return
      if (ranking.error) {
        setRows([])
        setError(
          ranking.error.code === 'PGRST202'
            ? 'Run supabase/leaderboard.sql in the Supabase SQL Editor, then refresh.'
            : errorMessage(ranking.error),
        )
      } else {
        setRows(ranking.data || [])
      }
      if (hist.error) setError((current) => current || errorMessage(hist.error))
      setHistory(hist.data || [])
      setLoading(false)
    }
    load()
    return () => {
      live = false
    }
  }, [view, year, month, canManage, reload])

  useEffect(() => {
    if (!canAward) return
    supabase
      .from('membership_tracker')
      .select('member_no, full_name')
      .order('member_no')
      .then(({ data }) => setMembers(data || []))
  }, [canAward])

  const refresh = useCallback(() => setReload((n) => n + 1), [])

  const nameByMember = useMemo(() => {
    const map = new Map(members.map((row) => [row.member_no, row.full_name]))
    rows.forEach((row) => map.set(row.member_no, row.full_name))
    return map
  }, [members, rows])

  const podium = rows.filter((row) => row.rank <= 3).slice(0, 3)
  const podiumOrder = [2, 1, 3]
    .map((place) => podium.find((row) => row.rank === place))
    .filter(Boolean)
  const rest = rows.filter((row) => !podium.includes(row))
  const winner = rows[0]
  const myRow = profile?.member_no ? rows.find((row) => row.member_no === profile.member_no) : null

  function shiftMonth(delta) {
    setCursor((current) => {
      const date = new Date(current.year, current.month - 1 + delta, 1)
      return { year: date.getFullYear(), month: date.getMonth() + 1 }
    })
  }

  async function removeEntry(entry) {
    if (!window.confirm(`Delete ${pointsLabel(entry.points)} for ${nameByMember.get(entry.member_no) || memberCode(entry.member_no)}?`)) return
    const { error: deleteError } = await supabase.from('volunteer_points').delete().eq('id', entry.id)
    if (deleteError) {
      setError(errorMessage(deleteError))
      return
    }
    setNotice('Entry deleted.')
    refresh()
  }

  return (
    <div className="page page-wide leaderboard-page">
      <header className="page-header">
        <div>
          <p className="eyebrow">Recognition</p>
          <h1>Leaderboard</h1>
          <p className="muted">Top KISLAP youth volunteers, ranked by points awarded by the officers.</p>
        </div>
        {canAward ? (
          <div className="header-actions">
            <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>
              <Plus size={16} /> Award points
            </button>
          </div>
        ) : null}
      </header>

      <div className="lb-controls">
        <div className="segmented" role="tablist" aria-label="Leaderboard view">
          <button type="button" className={view === 'month' ? 'active' : ''} onClick={() => setView('month')} role="tab" aria-selected={view === 'month'}>
            Monthly
          </button>
          <button type="button" className={view === 'all' ? 'active' : ''} onClick={() => setView('all')} role="tab" aria-selected={view === 'all'}>
            All time
          </button>
        </div>
        {view === 'month' ? (
          <div className="lb-month">
            <button type="button" className="icon-btn" onClick={() => shiftMonth(-1)} aria-label="Previous month">
              <ChevronLeft size={18} />
            </button>
            <h2>
              {MONTH_NAMES[month - 1]} {year}
            </h2>
            <button type="button" className="icon-btn" onClick={() => shiftMonth(1)} aria-label="Next month">
              <ChevronRight size={18} />
            </button>
            {!isCurrentMonth ? (
              <button type="button" className="btn btn-soft btn-sm" onClick={() => setCursor({ year: today.year, month: today.month })}>
                This month
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {error && <div className="alert">{error}</div>}
      {notice && <div className="alert alert-success">{notice}</div>}

      {loading ? (
        <div className="calendar-loading">
          <div className="spinner" />
          <p className="muted">Loading leaderboard…</p>
        </div>
      ) : rows.length === 0 ? (
        <div className="panel lb-empty">
          <Trophy size={36} />
          <h3>No points yet {view === 'month' ? `for ${MONTH_NAMES[month - 1]} ${year}` : ''}</h3>
          <p className="muted">{canAward ? 'Use "Award points" to recognize a volunteer.' : 'Check back once the officers record volunteer points.'}</p>
        </div>
      ) : (
        <>
          {view === 'month' && isFinishedMonth && winner ? (
            <div className="lb-winner-banner">
              <Trophy size={22} />
              <div>
                <p className="eyebrow">Volunteer of the Month · {MONTH_NAMES[month - 1]} {year}</p>
                <strong>
                  {rows
                    .filter((row) => row.rank === 1)
                    .map((row) => row.full_name)
                    .join(' & ')}
                </strong>
                <span className="muted small"> · {pointsLabel(winner.total_points)}</span>
              </div>
            </div>
          ) : null}

          {myRow ? (
            <p className="lb-my-rank">
              Your rank: <strong>#{myRow.rank}</strong> with {pointsLabel(myRow.total_points)}
            </p>
          ) : null}

          <section className="lb-podium" aria-label="Top 3">
            {podiumOrder.map((row) => (
              <PodiumCard key={row.member_no} row={row} place={row.rank} mine={row.member_no === profile?.member_no} />
            ))}
          </section>

          {rest.length ? (
            <section className="panel lb-list">
              {rest.map((row) => (
                <div key={row.member_no} className={`lb-row${row.member_no === profile?.member_no ? ' is-me' : ''}`}>
                  <span className="lb-rank">#{row.rank}</span>
                  <span className="lb-avatar lb-avatar-sm">{initials(row.full_name)}</span>
                  <div className="lb-row-main">
                    <strong>{row.full_name}</strong>
                    <span className="muted small">
                      {memberCode(row.member_no)} · {row.entries} entr{Number(row.entries) === 1 ? 'y' : 'ies'}
                      {row.top_category ? ` · mostly ${row.top_category}` : ''}
                    </span>
                  </div>
                  <span className="lb-points">{pointsLabel(row.total_points)}</span>
                </div>
              ))}
            </section>
          ) : null}
        </>
      )}

      {canManage ? (
        <section className="panel lb-history">
          <h3>
            Point entries · {MONTH_NAMES[month - 1]} {year}
          </h3>
          {history.length === 0 ? (
            <p className="muted">No entries logged this month.</p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Member</th>
                    <th>Points</th>
                    <th>Category</th>
                    <th>Reason</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {history.map((entry) => (
                    <tr key={entry.id}>
                      <td>{entry.awarded_on}</td>
                      <td>
                        {nameByMember.get(entry.member_no) || memberCode(entry.member_no)}
                        <br />
                        <span className="muted small">{memberCode(entry.member_no)}</span>
                      </td>
                      <td className={entry.points < 0 ? 'lb-neg' : 'lb-pos'}>{entry.points > 0 ? `+${entry.points}` : entry.points}</td>
                      <td>{entry.category}</td>
                      <td>{entry.reason || '—'}</td>
                      <td className="lb-actions">
                        {canEditDelete ? (
                          <>
                            <button type="button" className="icon-btn" aria-label="Edit entry" onClick={() => setEditing(entry)}>
                              <Pencil size={16} />
                            </button>
                            <button type="button" className="icon-btn" aria-label="Delete entry" onClick={() => removeEntry(entry)}>
                              <Trash2 size={16} />
                            </button>
                          </>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {editing ? (
        <PointsModal
          entry={editing === 'new' ? null : editing}
          members={members}
          nameByMember={nameByMember}
          onClose={() => setEditing(null)}
          onSaved={(message) => {
            setEditing(null)
            setNotice(message)
            refresh()
          }}
        />
      ) : null}
    </div>
  )
}

function PointsModal({ entry, members, nameByMember, onClose, onSaved }) {
  const [form, setForm] = useState({
    member_no: entry ? String(entry.member_no) : '',
    points: entry ? String(entry.points) : '',
    category: entry?.category || 'Outreach',
    reason: entry?.reason || '',
    awarded_on: entry?.awarded_on || todayParts().iso,
  })
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = members.length ? members : []
    if (!q) return list
    return list.filter(
      (row) => String(row.full_name || '').toLowerCase().includes(q) || memberCode(row.member_no).toLowerCase().includes(q),
    )
  }, [members, search])

  function setField(key, value) {
    setForm((current) => ({ ...current, [key]: value }))
  }

  async function onSubmit(event) {
    event.preventDefault()
    setError('')
    const memberNo = Number(form.member_no)
    const points = Number.parseInt(form.points, 10)
    if (!memberNo) return setError('Choose a member.')
    if (!Number.isFinite(points) || points === 0 || Math.abs(points) > 1000) {
      return setError('Points must be a whole number from -1000 to 1000 (not 0).')
    }
    setBusy(true)
    const payload = {
      member_no: memberNo,
      points,
      category: form.category,
      reason: form.reason.trim(),
      awarded_on: form.awarded_on,
    }
    const result = entry
      ? await supabase.from('volunteer_points').update(payload).eq('id', entry.id)
      : await supabase.from('volunteer_points').insert(payload)
    setBusy(false)
    if (result.error) {
      setError(
        result.error.code === '42501'
          ? 'You do not have permission to do that.'
          : errorMessage(result.error),
      )
      return
    }
    onSaved(entry ? 'Entry updated.' : 'Points awarded.')
  }

  return (
    <Modal
      title={entry ? 'Edit entry' : 'Award points'}
      subtitle="Use a negative number to correct a mistake."
      onClose={onClose}
      size="md"
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" form="points-form" className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : entry ? 'Save changes' : 'Award points'}
          </button>
        </>
      }
    >
      <form id="points-form" className="form" onSubmit={onSubmit}>
        {error && <div className="alert">{error}</div>}
        <label className="field">
          <span>Member</span>
          {members.length ? (
            <>
              <input className="input" type="search" placeholder="Search name or KISLAP-26-001" value={search} onChange={(e) => setSearch(e.target.value)} />
              <select className="input" value={form.member_no} onChange={(e) => setField('member_no', e.target.value)} size={1}>
                <option value="">Choose a member…</option>
                {filtered.map((row) => (
                  <option key={row.member_no} value={row.member_no}>
                    {memberCode(row.member_no)} · {row.full_name?.trim() || 'No name yet'}
                  </option>
                ))}
                {entry && !filtered.some((row) => row.member_no === entry.member_no) ? (
                  <option value={entry.member_no}>
                    {memberCode(entry.member_no)} · {nameByMember.get(entry.member_no) || ''}
                  </option>
                ) : null}
              </select>
            </>
          ) : (
            <input className="input" type="number" min="1" placeholder="Membership number, e.g. 12" value={form.member_no} onChange={(e) => setField('member_no', e.target.value)} />
          )}
        </label>
        <div className="field-row">
          <label className="field">
            <span>Points</span>
            <input className="input" type="number" step="1" min="-1000" max="1000" placeholder="e.g. 10" value={form.points} onChange={(e) => setField('points', e.target.value)} />
          </label>
          <label className="field">
            <span>Category</span>
            <select className="input" value={form.category} onChange={(e) => setField('category', e.target.value)}>
              {CATEGORIES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Date</span>
            <input className="input" type="date" value={form.awarded_on} onChange={(e) => setField('awarded_on', e.target.value)} />
          </label>
        </div>
        <label className="field">
          <span>Reason</span>
          <textarea className="input textarea" rows={3} maxLength={300} placeholder="Example: Led the barangay clean-up drive" value={form.reason} onChange={(e) => setField('reason', e.target.value)} />
        </label>
      </form>
    </Modal>
  )
}
