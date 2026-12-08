import { useMemo, useState } from 'react'
import Modal from './Modal'
import { supabase } from '../supabaseClient'
import { errorMessage } from '../lib/constants'
import { todayParts } from '../lib/calendar'
import { memberCode } from '../lib/tracker'

export const POINT_CATEGORIES = ['Outreach', 'Event', 'Meeting', 'Service', 'Bonus', 'Other']

/**
 * Award or edit volunteer points.
 * - entry: existing volunteer_points row for edit mode
 * - lockedMember: { member_no, full_name } locks the member field (Members page)
 * - members / nameByMember: used when the member picker is free (Leaderboard)
 */
export default function AwardPointsModal({ entry = null, lockedMember = null, members = [], nameByMember = new Map(), onClose, onSaved }) {
  const prefilledNo = lockedMember?.member_no ?? entry?.member_no ?? ''
  const [form, setForm] = useState({
    member_no: prefilledNo ? String(prefilledNo) : '',
    points: entry ? String(entry.points) : '',
    category: entry?.category || 'Outreach',
    reason: entry?.reason || '',
    awarded_on: entry?.awarded_on || todayParts().iso,
  })
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const memberLocked = Boolean(lockedMember?.member_no)
  const lockedLabel = lockedMember
    ? `${memberCode(lockedMember.member_no)} · ${lockedMember.full_name?.trim() || 'No name yet'}`
    : ''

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
          : result.error.code === 'PGRST205' || result.error.code === '42P01'
            ? 'Run supabase/leaderboard.sql in the Supabase SQL Editor, then try again.'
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
          {memberLocked ? (
            <input className="input" value={lockedLabel} readOnly />
          ) : members.length ? (
            <>
              <input
                className="input"
                type="search"
                placeholder="Search name or KISLAP-26-001"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <select className="input" value={form.member_no} onChange={(e) => setField('member_no', e.target.value)}>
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
            <input
              className="input"
              type="number"
              min="1"
              placeholder="Membership number, e.g. 12"
              value={form.member_no}
              onChange={(e) => setField('member_no', e.target.value)}
            />
          )}
        </label>
        <div className="field-row">
          <label className="field">
            <span>Points</span>
            <input
              className="input"
              type="number"
              step="1"
              min="-1000"
              max="1000"
              placeholder="e.g. 10"
              value={form.points}
              onChange={(e) => setField('points', e.target.value)}
            />
          </label>
          <label className="field">
            <span>Category</span>
            <select className="input" value={form.category} onChange={(e) => setField('category', e.target.value)}>
              {POINT_CATEGORIES.map((item) => (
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
          <textarea
            className="input textarea"
            rows={3}
            maxLength={300}
            placeholder="Example: Led the barangay clean-up drive"
            value={form.reason}
            onChange={(e) => setField('reason', e.target.value)}
          />
        </label>
      </form>
    </Modal>
  )
}
