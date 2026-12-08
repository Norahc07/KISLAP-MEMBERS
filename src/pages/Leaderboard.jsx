import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Crown, Pencil, Plus, Star, Trash2, Trophy, Users } from 'lucide-react'
import { supabase } from '../supabaseClient'
import { useAuth } from '../context/AuthContext'
import AwardPointsModal from '../components/AwardPointsModal'
import Avatar from '../components/Avatar'
import ConfirmDialog from '../components/ConfirmDialog'
import { errorMessage } from '../lib/constants'
import { MONTH_NAMES, todayParts } from '../lib/calendar'
import { memberCode } from '../lib/tracker'

const HISTORY_PAGE_SIZE = 10

function monthRange(year, month) {
  const pad = (n) => String(n).padStart(2, '0')
  const start = `${year}-${pad(month)}-01`
  const next = new Date(year, month, 1)
  const end = `${next.getFullYear()}-${pad(next.getMonth() + 1)}-01`
  return { start, end }
}

function pointsLabel(value) {
  const n = Number(value) || 0
  return `${n} pt${Math.abs(n) === 1 ? '' : 's'}`
}

function PodiumCard({ row, place, mine, photo }) {
  return (
    <div className={`lb-podium-card place-${place}${mine ? ' is-me' : ''}`}>
      <div className="lb-podium-medal">{place === 1 ? <Crown size={20} /> : <Star size={18} />}</div>
      <Avatar src={photo} name={row.full_name} size={56} className="lb-avatar-photo" />
      <strong className="lb-podium-name">{row.full_name}</strong>
      <span className="muted small">{memberCode(row.member_no)}</span>
      <span className="lb-podium-points">{pointsLabel(row.total_points)}</span>
      <span className="lb-podium-rank">#{row.rank}</span>
    </div>
  )
}

export default function Leaderboard() {
  const { profile, isAdmin, canDo } = useAuth()
  const today = todayParts()
  const [view, setView] = useState('month')
  const [cursor, setCursor] = useState({ year: today.year, month: today.month })
  const [rows, setRows] = useState([])
  const [history, setHistory] = useState([])
  const [members, setMembers] = useState([])
  const [photos, setPhotos] = useState(() => new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editing, setEditing] = useState(null) // null | 'new' | 'bulk' | entry
  const [deleting, setDeleting] = useState(null)
  const [historyPage, setHistoryPage] = useState(0)
  const [reload, setReload] = useState(0)

  const canAward = canDo('leaderboard_award')
  const canEditDelete = canDo('leaderboard_edit_delete')
  const canManage = isAdmin || canAward || canEditDelete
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
      const rosterRequest = supabase
        .from('membership_tracker')
        .select('member_no, full_name, members(photo_url)')
        .order('member_no')

      const [ranking, hist, roster] = await Promise.all([rankingRequest, historyRequest, rosterRequest])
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
      const nextHistory = hist.data || []
      setHistory(nextHistory)
      setHistoryPage((current) => {
        const pages = Math.max(1, Math.ceil(nextHistory.length / HISTORY_PAGE_SIZE))
        return Math.min(current, pages - 1)
      })

      if (!roster.error) {
        const list = (roster.data || []).map((row) => ({
          member_no: row.member_no,
          full_name: row.full_name,
          photo_url: row.members?.photo_url || null,
        }))
        setMembers(list)
        setPhotos(new Map(list.filter((row) => row.photo_url).map((row) => [row.member_no, row.photo_url])))
      }
      setLoading(false)
    }
    load()
    return () => {
      live = false
    }
  }, [view, year, month, canManage, reload])

  useEffect(() => {
    setHistoryPage(0)
  }, [view, year, month])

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

  const historyPages = Math.max(1, Math.ceil(history.length / HISTORY_PAGE_SIZE))
  const pagedHistory = history.slice(historyPage * HISTORY_PAGE_SIZE, historyPage * HISTORY_PAGE_SIZE + HISTORY_PAGE_SIZE)

  function shiftMonth(delta) {
    setCursor((current) => {
      const date = new Date(current.year, current.month - 1 + delta, 1)
      return { year: date.getFullYear(), month: date.getMonth() + 1 }
    })
  }

  async function confirmDeleteEntry() {
    if (!deleting) return
    const { error: deleteError } = await supabase.from('volunteer_points').delete().eq('id', deleting.id)
    if (deleteError) {
      setError(errorMessage(deleteError))
      throw deleteError
    }
    setNotice('Entry deleted.')
    setDeleting(null)
    refresh()
  }

  return (
    <div className="page page-wide leaderboard-page">
      <header className="page-header">
        <div>
          <p className="eyebrow">Recognition</p>
          <h1>Leaderboard</h1>
          <p className="muted">Top KISLAP youth volunteers, ranked by points awarded by the officers. Everyone signed in can view rankings and member profiles.</p>
        </div>
        {canAward ? (
          <div className="header-actions">
            <button type="button" className="btn btn-soft" onClick={() => setEditing('bulk')}>
              <Users size={16} /> Bulk award
            </button>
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
          <p className="muted">{canAward ? 'Use "Award points" or "Bulk award" to recognize volunteers.' : 'Check back once the officers record volunteer points.'}</p>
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
            <div className="lb-my-rank panel">
              <Avatar src={photos.get(myRow.member_no)} name={myRow.full_name} size={44} />
              <div>
                <p className="eyebrow">Your standing</p>
                <strong>
                  #{myRow.rank} · {pointsLabel(myRow.total_points)}
                </strong>
              </div>
            </div>
          ) : null}

          <section className="lb-podium" aria-label="Top 3">
            {podiumOrder.map((row) => (
              <PodiumCard
                key={row.member_no}
                row={row}
                place={row.rank}
                mine={row.member_no === profile?.member_no}
                photo={photos.get(row.member_no)}
              />
            ))}
          </section>

          {rest.length ? (
            <section className="panel lb-list">
              {rest.map((row) => (
                <div key={row.member_no} className={`lb-row${row.member_no === profile?.member_no ? ' is-me' : ''}`}>
                  <span className="lb-rank">#{row.rank}</span>
                  <Avatar src={photos.get(row.member_no)} name={row.full_name} size={38} />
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
          <div className="lb-history-head">
            <h3>
              Point entries · {MONTH_NAMES[month - 1]} {year}
            </h3>
            {history.length ? (
              <span className="muted small">
                {history.length} entr{history.length === 1 ? 'y' : 'ies'}
              </span>
            ) : null}
          </div>
          {history.length === 0 ? (
            <p className="muted">No entries logged this month.</p>
          ) : (
            <>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Member</th>
                      <th>Points</th>
                      <th>Category</th>
                      <th>Reason</th>
                      {canEditDelete ? <th /> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {pagedHistory.map((entry) => (
                      <tr key={entry.id}>
                        <td>{entry.awarded_on}</td>
                        <td>
                          <div className="lb-history-member">
                            <Avatar
                              src={photos.get(entry.member_no)}
                              name={nameByMember.get(entry.member_no) || memberCode(entry.member_no)}
                              size={32}
                            />
                            <div>
                              {nameByMember.get(entry.member_no) || memberCode(entry.member_no)}
                              <br />
                              <span className="muted small">{memberCode(entry.member_no)}</span>
                            </div>
                          </div>
                        </td>
                        <td className={entry.points < 0 ? 'lb-neg' : 'lb-pos'}>{entry.points > 0 ? `+${entry.points}` : entry.points}</td>
                        <td>{entry.category}</td>
                        <td>{entry.reason || '—'}</td>
                        {canEditDelete ? (
                          <td className="lb-actions">
                            <button type="button" className="icon-btn" aria-label="Edit entry" onClick={() => setEditing(entry)}>
                              <Pencil size={16} />
                            </button>
                            <button type="button" className="icon-btn" aria-label="Delete entry" onClick={() => setDeleting(entry)}>
                              <Trash2 size={16} />
                            </button>
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {historyPages > 1 ? (
                <div className="pager">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={historyPage === 0}
                    onClick={() => setHistoryPage((current) => current - 1)}
                  >
                    Previous
                  </button>
                  <span>
                    Page {historyPage + 1} of {historyPages}
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={historyPage + 1 >= historyPages}
                    onClick={() => setHistoryPage((current) => current + 1)}
                  >
                    Next
                  </button>
                </div>
              ) : null}
            </>
          )}
        </section>
      ) : null}

      {editing ? (
        <AwardPointsModal
          entry={editing === 'new' || editing === 'bulk' ? null : editing}
          members={members}
          nameByMember={nameByMember}
          onClose={() => setEditing(null)}
          onSaved={(message) => {
            setEditing(null)
            setNotice(message)
            refresh()
          }}
          key={editing === 'bulk' ? 'bulk' : editing === 'new' ? 'new' : editing.id}
          {...(editing === 'bulk' ? { defaultMulti: true } : {})}
        />
      ) : null}

      {deleting ? (
        <ConfirmDialog
          title="Delete point entry?"
          message={`Remove ${pointsLabel(deleting.points)} for ${nameByMember.get(deleting.member_no) || memberCode(deleting.member_no)} (${deleting.category}${deleting.reason ? ` · ${deleting.reason}` : ''})? This cannot be undone.`}
          confirmLabel="Delete entry"
          onConfirm={confirmDeleteEntry}
          onClose={() => setDeleting(null)}
        />
      ) : null}
    </div>
  )
}
