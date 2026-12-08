import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import Modal from './Modal'
import { supabase } from '../supabaseClient'
import { errorMessage } from '../lib/constants'
import { todayParts } from '../lib/calendar'
import { memberCode } from '../lib/tracker'

function memberLabel(row, nameByMember) {
  const name = row.full_name?.trim() || nameByMember?.get?.(row.member_no) || 'No name yet'
  return `${memberCode(row.member_no)} · ${name}`
}

export const POINT_CATEGORIES = ['Outreach', 'Event', 'Meeting', 'Service', 'Bonus', 'Other']

const SCALE = [
  { points: 5, label: 'Small help', tip: 'Attended a meeting, short assist' },
  { points: 10, label: 'Solid contribution', tip: 'Helped run an activity or outreach' },
  { points: 15, label: 'Major role', tip: 'Led or carried a big part of an event' },
  { points: 20, label: 'Day lead', tip: 'Overall volunteer lead for the day' },
  { points: 25, label: 'Outstanding', tip: 'Whole-day leadership / exceptional work' },
]

const RUBRICS = [
  {
    category: 'Outreach',
    items: [
      { points: 10, label: 'House-to-house / barangay profiling help', example: 'Helped collect youth profiles in Brgy. X' },
      { points: 15, label: 'Led a youth mapping or survey team', example: 'Led profiling team in Brgy. Y' },
      { points: 20, label: 'Major outreach lead', example: 'Organized full outreach day' },
    ],
  },
  {
    category: 'Event',
    items: [
      { points: 10, label: 'Assisted setup / cleanup', example: 'Setup and cleanup at sports fest' },
      { points: 15, label: 'Emcee / facilitator / marshal', example: 'Marshal at youth forum' },
      { points: 20, label: 'Overall volunteer lead for the day', example: 'Day lead for KISLAP event' },
      { points: 25, label: 'Outstanding event leadership', example: 'Led full-day community event' },
    ],
  },
  {
    category: 'Meeting',
    items: [
      { points: 5, label: 'Present and participated', example: 'Attended officers meeting' },
      { points: 10, label: 'Presented a report or facilitated', example: 'Presented monthly report' },
    ],
  },
  {
    category: 'Service',
    items: [
      { points: 10, label: 'Clean-up, packing, community service', example: 'Barangay clean-up drive – zone 3' },
      { points: 15, label: 'Organized the service activity', example: 'Organized relief packing' },
      { points: 20, label: 'Led a major service day', example: 'Led whole-day community service' },
    ],
  },
  {
    category: 'Bonus',
    items: [
      { points: 5, label: 'Went above and beyond (small)', example: 'Extra help after the event' },
      { points: 10, label: 'Perfect attendance for the month', example: 'Perfect attendance for March' },
      { points: 10, label: 'Recruited a new active volunteer', example: 'Recruited a new KISLAP volunteer' },
      { points: 15, label: 'Exceptional unexpected contribution', example: 'Emergency response support' },
    ],
  },
]

/**
 * Award or edit volunteer points.
 * - entry: existing volunteer_points row for edit mode
 * - lockedMember: { member_no, full_name } locks the member field (Members page)
 * - members / nameByMember: used when the member picker is free (Leaderboard)
 */
export default function AwardPointsModal({
  entry = null,
  lockedMember = null,
  members = [],
  nameByMember = new Map(),
  defaultMulti = false,
  onClose,
  onSaved,
}) {
  const prefilledNo = lockedMember?.member_no ?? entry?.member_no ?? ''
  const allowMulti = !entry && !lockedMember
  const [tab, setTab] = useState('award')
  const [mode, setMode] = useState(allowMulti && defaultMulti ? 'multi' : 'single') // single | multi
  const [form, setForm] = useState({
    member_no: prefilledNo ? String(prefilledNo) : '',
    points: entry ? String(entry.points) : '',
    category: entry?.category || 'Outreach',
    reason: entry?.reason || '',
    awarded_on: entry?.awarded_on || todayParts().iso,
  })
  const [selectedNos, setSelectedNos] = useState(() => new Set())
  const [search, setSearch] = useState('')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pickerRef = useRef(null)

  const memberLocked = Boolean(lockedMember?.member_no)
  const lockedLabel = lockedMember
    ? `${memberCode(lockedMember.member_no)} · ${lockedMember.full_name?.trim() || 'No name yet'}`
    : ''
  const isMulti = allowMulti && mode === 'multi'

  const selectedMember = useMemo(() => {
    if (!form.member_no) return null
    const no = Number(form.member_no)
    return (
      members.find((row) => row.member_no === no) ||
      (entry && entry.member_no === no
        ? { member_no: entry.member_no, full_name: nameByMember.get(entry.member_no) || '' }
        : null)
    )
  }, [form.member_no, members, entry, nameByMember])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = members.length ? members : []
    if (!q) return list
    return list.filter(
      (row) => String(row.full_name || '').toLowerCase().includes(q) || memberCode(row.member_no).toLowerCase().includes(q),
    )
  }, [members, search])

  useEffect(() => {
    if (!pickerOpen) return undefined
    function onDoc(event) {
      if (pickerRef.current && !pickerRef.current.contains(event.target)) setPickerOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [pickerOpen])

  function setField(key, value) {
    setForm((current) => ({ ...current, [key]: value }))
  }

  function pickMember(row) {
    setField('member_no', String(row.member_no))
    setSearch('')
    setPickerOpen(false)
  }

  function onMemberInputChange(value) {
    setSearch(value)
    setPickerOpen(true)
    if (form.member_no) setField('member_no', '')
  }

  function toggleSelected(memberNo) {
    setSelectedNos((current) => {
      const next = new Set(current)
      if (next.has(memberNo)) next.delete(memberNo)
      else next.add(memberNo)
      return next
    })
  }

  function selectFiltered() {
    setSelectedNos((current) => {
      const next = new Set(current)
      filtered.forEach((row) => next.add(row.member_no))
      return next
    })
  }

  function clearSelected() {
    setSelectedNos(new Set())
  }

  const memberInputValue = pickerOpen || !selectedMember
    ? search
    : memberLabel(selectedMember, nameByMember)

  function applyRubric({ points, category, example }) {
    setForm((current) => ({
      ...current,
      points: String(points),
      category,
      reason: current.reason.trim() ? current.reason : example || current.reason,
    }))
    setTab('award')
  }

  function submitError(resultError) {
    return resultError.code === '42501'
      ? 'You do not have permission to do that.'
      : resultError.code === 'PGRST205' || resultError.code === '42P01'
        ? 'Run supabase/leaderboard.sql in the Supabase SQL Editor, then try again.'
        : errorMessage(resultError)
  }

  async function onSubmit(event) {
    event.preventDefault()
    setError('')
    const points = Number.parseInt(form.points, 10)
    if (!Number.isFinite(points) || points === 0 || Math.abs(points) > 1000) {
      return setError('Points must be a whole number from -1000 to 1000 (not 0).')
    }

    if (isMulti) {
      const nos = [...selectedNos]
      if (!nos.length) return setError('Select at least one member.')
      setBusy(true)
      const payload = nos.map((member_no) => ({
        member_no,
        points,
        category: form.category,
        reason: form.reason.trim(),
        awarded_on: form.awarded_on,
      }))
      const result = await supabase.from('volunteer_points').insert(payload)
      setBusy(false)
      if (result.error) {
        setError(submitError(result.error))
        return
      }
      onSaved(`Awarded ${points > 0 ? '+' : ''}${points} pts to ${nos.length} member${nos.length === 1 ? '' : 's'}.`)
      return
    }

    const memberNo = Number(form.member_no)
    if (!memberNo) return setError('Choose a member.')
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
      setError(submitError(result.error))
      return
    }
    onSaved(entry ? 'Entry updated.' : 'Points awarded.')
  }

  const saveLabel = busy
    ? 'Saving…'
    : entry
      ? 'Save changes'
      : isMulti
        ? `Award to ${selectedNos.size || 0}`
        : 'Award points'

  return (
    <Modal
      title={entry ? 'Edit entry' : isMulti ? 'Bulk award points' : 'Award points'}
      subtitle={isMulti ? 'Same points, category, reason, and date for every selected member.' : 'Use the Rubrics tab if you are unsure how many points to give.'}
      onClose={onClose}
      size="md"
      className="award-points-modal"
      footer={
        tab === 'award' ? (
          <>
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button type="submit" form="points-form" className="btn btn-primary" disabled={busy}>
              {saveLabel}
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-soft" onClick={() => setTab('award')}>
            Back to form
          </button>
        )
      }
    >
      <div className="segmented award-points-tabs" role="tablist" aria-label="Award points sections">
        <button type="button" className={tab === 'award' ? 'active' : ''} onClick={() => setTab('award')} role="tab" aria-selected={tab === 'award'}>
          Award
        </button>
        <button type="button" className={tab === 'rubrics' ? 'active' : ''} onClick={() => setTab('rubrics')} role="tab" aria-selected={tab === 'rubrics'}>
          Rubrics
        </button>
      </div>

      {tab === 'award' ? (
        <form id="points-form" className="form" onSubmit={onSubmit}>
          {error && <div className="alert">{error}</div>}

          {allowMulti ? (
            <div className="segmented award-mode-tabs" role="tablist" aria-label="Award mode">
              <button type="button" className={mode === 'single' ? 'active' : ''} onClick={() => setMode('single')} role="tab" aria-selected={mode === 'single'}>
                One member
              </button>
              <button type="button" className={mode === 'multi' ? 'active' : ''} onClick={() => setMode('multi')} role="tab" aria-selected={mode === 'multi'}>
                Multiple members
              </button>
            </div>
          ) : null}

          {isMulti ? (
            <div className="field">
              <span>Members ({selectedNos.size} selected)</span>
              <input
                className="input"
                type="search"
                placeholder="Filter name or KISLAP-26-001"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <div className="award-multi-toolbar">
                <button type="button" className="btn btn-ghost btn-sm" onClick={selectFiltered} disabled={!filtered.length}>
                  Select filtered ({filtered.length})
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={clearSelected} disabled={!selectedNos.size}>
                  Clear
                </button>
              </div>
              <div className="award-multi-list check-list">
                {filtered.length ? (
                  filtered.map((row) => (
                    <label key={row.member_no} className="check award-multi-item">
                      <input
                        type="checkbox"
                        checked={selectedNos.has(row.member_no)}
                        onChange={() => toggleSelected(row.member_no)}
                      />
                      <span>{memberLabel(row, nameByMember)}</span>
                    </label>
                  ))
                ) : (
                  <p className="muted small">No members match.</p>
                )}
              </div>
            </div>
          ) : (
            <div className="field">
              <span>Member</span>
              {memberLocked ? (
                <input className="input" value={lockedLabel} readOnly />
              ) : members.length ? (
                <div className="member-combobox" ref={pickerRef}>
                  <div className="member-combobox-control">
                    <input
                      className="input"
                      type="text"
                      role="combobox"
                      aria-expanded={pickerOpen}
                      aria-controls="award-member-list"
                      aria-autocomplete="list"
                      placeholder="Search name or KISLAP-26-001"
                      value={memberInputValue}
                      onChange={(e) => onMemberInputChange(e.target.value)}
                      onFocus={() => {
                        setPickerOpen(true)
                        if (selectedMember) setSearch('')
                      }}
                      autoComplete="off"
                    />
                    <button
                      type="button"
                      className="member-combobox-toggle"
                      aria-label="Open member list"
                      onClick={() => {
                        setPickerOpen((open) => !open)
                        if (selectedMember) setSearch('')
                      }}
                    >
                      <ChevronDown size={16} />
                    </button>
                  </div>
                  {pickerOpen ? (
                    <ul id="award-member-list" className="member-combobox-list" role="listbox">
                      {filtered.length ? (
                        filtered.map((row) => {
                          const selected = String(row.member_no) === String(form.member_no)
                          return (
                            <li key={row.member_no} role="option" aria-selected={selected}>
                              <button
                                type="button"
                                className={`member-combobox-option${selected ? ' is-selected' : ''}`}
                                onClick={() => pickMember(row)}
                              >
                                {memberLabel(row, nameByMember)}
                              </button>
                            </li>
                          )
                        })
                      ) : (
                        <li className="member-combobox-empty muted small">No members match.</li>
                      )}
                    </ul>
                  ) : null}
                </div>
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
            </div>
          )}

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
            <span>Reason / activity</span>
            <textarea
              className="input textarea"
              rows={3}
              maxLength={300}
              placeholder="Example: BAKAONE mangrove / bakawan tree planting"
              value={form.reason}
              onChange={(e) => setField('reason', e.target.value)}
            />
          </label>
        </form>
      ) : (
        <div className="award-rubrics">
          <p className="muted small">
            Suggested guide for officers. Tap a row to fill points and category on the Award tab. Prefer one entry per activity. Usual monthly range for a strong volunteer: about 40–100 points.
          </p>

          <section className="award-rubric-block">
            <h3>Quick scale</h3>
            <div className="award-scale">
              {SCALE.map((item) => (
                <button
                  key={item.points}
                  type="button"
                  className="award-scale-chip"
                  onClick={() => applyRubric({ points: item.points, category: form.category || 'Other', example: '' })}
                >
                  <strong>+{item.points}</strong>
                  <span>{item.label}</span>
                  <em>{item.tip}</em>
                </button>
              ))}
            </div>
          </section>

          {RUBRICS.map((group) => (
            <section key={group.category} className="award-rubric-block">
              <h3>{group.category}</h3>
              <ul className="award-rubric-list">
                {group.items.map((item) => (
                  <li key={`${group.category}-${item.points}-${item.label}`}>
                    <button
                      type="button"
                      className="award-rubric-item"
                      onClick={() => applyRubric({ points: item.points, category: group.category, example: item.example })}
                    >
                      <span className="award-rubric-pts">+{item.points}</span>
                      <span className="award-rubric-copy">
                        <strong>{item.label}</strong>
                        <em>{item.example}</em>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}

          <p className="muted small">
            Use negative points (−5 to −10) only to correct a mistake. Cap a single entry around +30 unless it is truly exceptional.
          </p>
        </div>
      )}
    </Modal>
  )
}
