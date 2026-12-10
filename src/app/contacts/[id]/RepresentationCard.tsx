'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'

type Representative = {
  id: string
  name: string
  representationNotes?: string | null
  email: string | null
  company: { name: string } | null
}

const control = 'w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900'

function RepresentativeEditor({ writerId, role, representatives }: {
  writerId: string; role: 'Agent' | 'Manager'; representatives: Representative[]
}) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [creating, setCreating] = useState(false)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [options, setOptions] = useState<Representative[]>([])
  const [search, setSearch] = useState('')
  const [notes, setNotes] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [details, setDetails] = useState({ name: '', email: '', company: '', phone: '' })
  const prefix = `${writerId}-${role.toLowerCase()}`
  const visible = options.filter(rep => `${rep.name} ${rep.company?.name || ''} ${rep.email || ''}`.toLowerCase().includes(search.toLowerCase()))

  async function open() {
    setEditing(true)
    setCreating(false)
    setSelectedId('')
    setSearch('')
    setNotes('')
    setDetails({ name: '', email: '', company: '', phone: '' })
    setError('')
    setNotice('')
    setLoading(true)
    try {
      const response = await fetch(`/api/contacts?type=${role.toUpperCase()}`)
      const data = await response.json()
      if (!response.ok || !Array.isArray(data)) throw new Error(data.error || 'Could not load contacts')
      setOptions(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load contacts. Try again.')
    } finally { setLoading(false) }
  }

  async function save(unlinkId?: string) {
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const body = { notes, role: role.toUpperCase(), action: unlinkId ? 'unlink' : 'link', ...(unlinkId ? { representativeId: unlinkId } : creating ? { newRepresentative: details } : { representativeId: selectedId }) }
      const response = await fetch(`/api/contacts/${writerId}/representation`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Could not save representation')
      setEditing(false)
      setNotice(unlinkId ? `${role} unlinked. The contact remains in the CRM.` : `${role} saved.`)
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save representation. Try again.')
    } finally { setSaving(false) }
  }

  return (
    <section className="min-w-0 rounded-lg border border-slate-200 p-4" aria-labelledby={`${prefix}-title`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`${prefix}-title`} className="font-medium text-slate-900">{role}</h3>
        {!editing && <button type="button" disabled={saving} onClick={open} className="text-sm font-medium text-blue-600 hover:underline disabled:opacity-50">{`Add ${role.toLowerCase()}`}</button>}
      </div>
      {representatives.length ? representatives.map(representative => (
        <div key={representative.id} className="mt-3 space-y-1 break-words border-t border-slate-100 pt-3 text-sm">
          <Link href={`/contacts/${representative.id}`} className="font-medium text-blue-600 hover:underline">{representative.name}</Link>
          {representative.company && <p className="text-slate-600">{representative.company.name}</p>}
          {representative.email && <a href={`mailto:${representative.email}`} className="block break-all text-blue-600 hover:underline">{representative.email}</a>}
          {representative.representationNotes && <p className="whitespace-pre-wrap text-slate-600">{representative.representationNotes}</p>}
          <button type="button" disabled={saving} onClick={() => save(representative.id)} className="py-1 text-xs text-red-700 hover:underline disabled:opacity-50" aria-label={`Unlink ${representative.name} as ${role.toLowerCase()}`}>Unlink</button>
        </div>
      )) : <p className="mt-2 text-sm text-slate-500">No {role.toLowerCase()} linked.</p>}
      {editing && (
        <form className="mt-4 space-y-3" onSubmit={event => { event.preventDefault(); void save() }}>
          <fieldset disabled={saving} className="min-w-0 space-y-3">
            <legend className="sr-only">Edit {role.toLowerCase()}</legend>
            <div className="flex flex-wrap gap-3 text-sm">
              <label className="flex items-center gap-2"><input type="radio" name={`${prefix}-mode`} checked={!creating} onChange={() => { setCreating(false); setError('') }} />Existing contact</label>
              <label className="flex items-center gap-2"><input type="radio" name={`${prefix}-mode`} checked={creating} onChange={() => { setCreating(true); setError('') }} />Create new</label>
            </div>
            {creating ? <>
              {(['name', 'email', 'company', 'phone'] as const).map(key => (
                <div key={key}>
                  <label htmlFor={`${prefix}-${key}`} className="mb-1 block text-sm text-slate-700">{key === 'company' ? 'Agency / management company' : key.charAt(0).toUpperCase() + key.slice(1)}{key === 'name' ? ' (required)' : ' (optional)'}</label>
                  <input id={`${prefix}-${key}`} className={control} type={key === 'email' ? 'email' : key === 'phone' ? 'tel' : 'text'} required={key === 'name'} maxLength={300} value={details[key]} onChange={event => setDetails({ ...details, [key]: event.target.value })} />
                </div>
              ))}
              <p className="text-xs text-slate-500">Creates the contact and links them in one save. Existing company names are reused; duplicate contacts are flagged for review.</p>
            </> : loading ? <p role="status" className="text-sm text-slate-500">Loading contacts…</p> : <>
              <label htmlFor={`${prefix}-search`} className="block text-sm text-slate-700">Search {role.toLowerCase()} contacts</label>
              <input id={`${prefix}-search`} type="search" className={control} value={search} onChange={event => { setSearch(event.target.value); setSelectedId('') }} placeholder="Name, company or email" />
              <label htmlFor={`${prefix}-select`} className="block text-sm text-slate-700">Select {role.toLowerCase()}</label>
              <select id={`${prefix}-select`} className={control} value={selectedId} required onChange={event => setSelectedId(event.target.value)}>
                <option value="">Choose a contact</option>
                {visible.map(rep => <option key={rep.id} value={rep.id}>{rep.name}{rep.company ? ` — ${rep.company.name}` : ''}{rep.email ? ` (${rep.email})` : ''}</option>)}
              </select>
              {visible.length === 0 && <p className="text-sm text-slate-500">No matches. Search again or choose Create new.</p>}
              <button type="button" onClick={open} className="text-xs text-blue-600 hover:underline">Reload contacts</button>
            </>}
            <div>
              <label htmlFor={`${prefix}-notes`} className="mb-1 block text-sm text-slate-700">Details (optional)</label>
              <textarea id={`${prefix}-notes`} className={control} rows={2} maxLength={2000} value={notes} onChange={event => setNotes(event.target.value)} placeholder="e.g. Canadian TV representation; confirmed by email in February 2026" />
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <button type="submit" disabled={saving || (!creating && (loading || !selectedId))} className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50">{saving ? 'Saving…' : creating ? `Create & link ${role.toLowerCase()}` : 'Save link'}</button>
              <button type="button" onClick={() => { setEditing(false); setError('') }} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">Cancel</button>
            </div>
          </fieldset>
        </form>
      )}
      {error && <p role="alert" className="mt-3 break-words text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="mt-3 text-sm text-green-700">{notice}</p>}
    </section>
  )
}

export default function RepresentationCard({ writerId, agents, managers }: {
  writerId: string; agents: Representative[]; managers: Representative[]
}) {
  return <div className="min-w-0 rounded-xl bg-white p-4 shadow-[0_1px_3px_rgba(16,24,40,0.06)] sm:p-6">
    <h2 className="mb-1 text-lg font-semibold text-slate-900">Representation</h2>
    <p className="mb-4 text-sm text-slate-500">Link agents and managers from your CRM, including multiple representatives.</p>
    <div className="grid min-w-0 gap-4 sm:grid-cols-2">
      <RepresentativeEditor writerId={writerId} role="Agent" representatives={agents} />
      <RepresentativeEditor writerId={writerId} role="Manager" representatives={managers} />
    </div>
  </div>
}
