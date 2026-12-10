import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { prepareRepresentationUpdate, representationFailure, RepresentationError } from '@/lib/contact-representation'
import { prisma } from '@/lib/db'
import { logActivity, calculateChanges } from '@/lib/activity'
import { requireApiAuth, isAuthResponse } from '@/lib/api-auth'

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireApiAuth()
    if (isAuthResponse(session)) return session
    const { id } = await params
    
    const contact = await prisma.contact.findUnique({
      where: { id },
      include: {
        agent: true,
        manager: true,
        company: true,
        additionalRepresentatives: { include: { representative: { include: { company: true } } } },
      },
    })

    if (!contact) {
      return NextResponse.json({ error: 'Contact not found' }, { status: 404 })
    }

    return NextResponse.json(contact)
  } catch (error) {
    console.error('Error fetching contact:', error)
    return NextResponse.json({ error: 'Failed to fetch contact' }, { status: 500 })
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireApiAuth()
    if (isAuthResponse(session)) return session
    const { id } = await params
    const body = await request.json()

    // Get the existing contact for change tracking
    const existingContact = await prisma.contact.findUnique({
      where: { id },
    })

    if (!existingContact) {
      return NextResponse.json({ error: 'Contact not found' }, { status: 404 })
    }

    // All editable fields
    const allowedFields = [
      'type', 'name', 'email', 'phone', 'imdbUrl', 'notes',
      'writerLevel', 'writerTier', 'writerGenres', 'writerVoice', 'citizenship', 'isCanadian', 'unionMembership',
      'agentVibe', 'execTitle', 'execRole', 'lookingFor',
      'agentId', 'managerId', 'companyId'
    ]
    const updateData: Record<string, unknown> = {}

    for (const field of allowedFields) {
      if (field in body) {
        // Convert empty strings to null for optional fields
        const value = body[field]
        updateData[field] = value === '' ? null : value
      }
    }

    if (updateData.type && updateData.type !== 'WRITER') {
      updateData.writerTier = null
    } else if (updateData.type === 'WRITER' && !updateData.writerTier && !existingContact.writerTier) {
      updateData.writerTier = 'CONSIDER_WORKING_WITH'
    }

    if (Object.keys(updateData).length === 0 && !body.newAgent && !body.newManager) {
      return NextResponse.json(
        { error: 'No valid fields to update' },
        { status: 400 }
      )
    }

    const contact = await prisma.$transaction(async (tx) => {
      const current = await tx.contact.findUnique({ where: { id } })
      if (!current) throw new RepresentationError('Contact not found', 404)
      Object.assign(updateData, await prepareRepresentationUpdate(tx, current, { ...body, ...updateData }))
      return tx.contact.update({
        where: { id },
        data: updateData,
        include: {
          agent: true,
          manager: true,
        },
      })

    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })

    // Log activity with changes
    const changes = calculateChanges(
      existingContact as unknown as Record<string, unknown>,
      updateData
    )
    await logActivity({
      action: 'updated',
      entityType: 'contact',
      entityId: contact.id,
      entityName: contact.name,
      changes,
    })

    return NextResponse.json(contact)
  } catch (error) {
    const failure = representationFailure(error)
    if (failure) return NextResponse.json({ error: failure.error }, { status: failure.status })
    console.error('Error updating contact:', error)
    return NextResponse.json(
      { error: 'Failed to update contact' },
      { status: 500 }
    )
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireApiAuth()
    if (isAuthResponse(session)) return session
    const { id } = await params
    
    // Get contact name before deleting
    const contact = await prisma.contact.findUnique({
      where: { id },
      select: { name: true },
    })

    await prisma.contact.delete({
      where: { id },
    })

    // Log activity
    if (contact) {
      await logActivity({
        action: 'deleted',
        entityType: 'contact',
        entityId: id,
        entityName: contact.name,
      })
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Error deleting contact:', error)
    return NextResponse.json(
      { error: 'Failed to delete contact' },
      { status: 500 }
    )
  }
}
