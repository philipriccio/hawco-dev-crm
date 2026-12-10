import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { ContactType, WriterLevel, WriterTier, Prisma } from '@prisma/client'
import { resolveRepresentation, representationFailure, RepresentationError } from '@/lib/contact-representation'
import { logActivity } from '@/lib/activity'
import { requireApiAuth, isAuthResponse } from '@/lib/api-auth'

export async function GET(request: NextRequest) {
  const session = await requireApiAuth()
  if (isAuthResponse(session)) return session

  const searchParams = request.nextUrl.searchParams
  const type = searchParams.get('type')
  const search = searchParams.get('search')
  const writerTier = searchParams.get('writerTier')

  const where: Record<string, unknown> = {}

  if (type) {
    where.type = type.toUpperCase()
  }
  if (writerTier) {
    where.type = 'WRITER'
    where.writerTier = writerTier.toUpperCase()
  }
  if (search) {
    where.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { email: { contains: search, mode: 'insensitive' } },
    ]
  }

  const contacts = await prisma.contact.findMany({
    where,
    include: {
      company: true,
    },
    orderBy: { name: 'asc' },
  })

  return NextResponse.json(contacts)
}

export async function POST(request: NextRequest) {
  try {
    const session = await requireApiAuth()
    if (isAuthResponse(session)) return session
    const data = await request.json()

    // Clean up empty strings to null
    const cleanData = Object.fromEntries(
      Object.entries(data).map(([key, value]) => [
        key,
        value === '' ? null : value,
      ])
    )

    if (!cleanData.name || typeof cleanData.name !== 'string' || !Object.values(ContactType).includes(cleanData.type as ContactType)) {
      throw new RepresentationError('A contact name and valid type are required')
    }
    const contact = await prisma.$transaction(async (tx) => {
      const links = await resolveRepresentation(tx, cleanData, cleanData.type as string)
      return tx.contact.create({
        data: {
          type: cleanData.type as ContactType,
          name: cleanData.name as string,
          email: cleanData.email as string | null,
          phone: cleanData.phone as string | null,
          imdbUrl: cleanData.imdbUrl as string | null,
          notes: cleanData.notes as string | null,
          agentId: links.agentId,
          managerId: links.managerId,
          companyId: cleanData.companyId as string | null,
          // Writer fields
          writerLevel: cleanData.writerLevel as WriterLevel | null,
          writerTier: cleanData.type === 'WRITER'
            ? ((cleanData.writerTier as WriterTier | null) || 'CONSIDER_WORKING_WITH')
            : null,
          writerGenres: cleanData.writerGenres as string | null,
          writerVoice: cleanData.writerVoice as string | null,
          citizenship: cleanData.citizenship as string | null,
          isCanadian: (cleanData.isCanadian as boolean) || false,
          unionMembership: cleanData.unionMembership as string | null,
          // Agent/Manager fields
          agentVibe: cleanData.agentVibe as string | null,
          // Network exec fields
          execTitle: cleanData.execTitle as string | null,
          execRole: cleanData.execRole as string | null,
        },
      })

    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })

    // Log activity
    await logActivity({
      action: 'created',
      entityType: 'contact',
      entityId: contact.id,
      entityName: contact.name,
    })

    return NextResponse.json(contact)
  } catch (error) {
    const failure = representationFailure(error)
    if (failure) return NextResponse.json({ error: failure.error }, { status: failure.status })
    console.error('Error creating contact:', error)
    return NextResponse.json(
      { error: 'Failed to create contact' },
      { status: 500 }
    )
  }
}
