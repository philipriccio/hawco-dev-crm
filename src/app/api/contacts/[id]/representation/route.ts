import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { requireApiAuth, isAuthResponse } from '@/lib/api-auth'
import { RepresentationError, resolveRepresentation, representationFailure } from '@/lib/contact-representation'
import { logActivity } from '@/lib/activity'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireApiAuth()
  if (isAuthResponse(session)) return session
  try {
    const { id } = await params
    const body = await request.json()
    if (!body || !['AGENT', 'MANAGER'].includes(body.role) || !['link', 'unlink'].includes(body.action)) throw new RepresentationError('Choose an agent or manager and a valid action')
    if (body.notes !== undefined && body.notes !== null && (typeof body.notes !== 'string' || body.notes.length > 2000)) throw new RepresentationError('Details must be text, at most 2,000 characters')
    const notes = typeof body.notes === 'string' ? body.notes.trim() || null : body.notes
    const role = body.role as 'AGENT' | 'MANAGER'
    const field = role === 'AGENT' ? 'agentId' : 'managerId'
    const nested = role === 'AGENT' ? 'newAgent' : 'newManager'
    const result = await prisma.$transaction(async tx => {
      const writer = await tx.contact.findUnique({ where: { id } })
      if (!writer) throw new RepresentationError('Writer not found', 404)
      if (writer.type !== 'WRITER') throw new RepresentationError('Only writers can have representation')
      if (body.action === 'unlink') {
        if (typeof body.representativeId !== 'string' || !body.representativeId) throw new RepresentationError('Choose the representative to unlink')
        await tx.contactRepresentation.deleteMany({ where: { writerId: id, representativeId: body.representativeId, role } })
        // Removing a primary link must not leave the legacy view showing it.
        if (writer[field] === body.representativeId) await tx.contact.update({ where: { id }, data: { [field]: null } })
        return { name: writer.name, representativeId: body.representativeId }
      }
      const links = await resolveRepresentation(tx, { [field]: body.representativeId, [nested]: body.newRepresentative }, 'WRITER', id)
      const representativeId = links[field]
      if (!representativeId) throw new RepresentationError('Select or create a representative')
      // Union with primary links: no duplicate row and no arbitrary primary choice.
      if (writer[field] !== representativeId || notes !== undefined) await tx.contactRepresentation.upsert({
        where: { writerId_representativeId_role: { writerId: id, representativeId, role } },
        create: { writerId: id, representativeId, role, notes }, update: notes !== undefined ? { notes } : {},
      })
      return { name: writer.name, representativeId }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })
    await logActivity({ action: 'updated', entityType: 'contact', entityId: id, entityName: result.name,
      changes: { representation: { action: body.action, role, representativeId: result.representativeId } }, userId: session.id })
    return NextResponse.json({ success: true })
  } catch (error) {
    const failure = representationFailure(error)
    if (failure) return NextResponse.json({ error: failure.error }, { status: failure.status })
    console.error('Error saving representation:', error)
    return NextResponse.json({ error: 'Could not save representation. Please try again.' }, { status: 500 })
  }
}
