import { Prisma } from '@prisma/client'

export class RepresentationError extends Error {
  constructor(message: string, public status = 400) { super(message) }
}

function optionalText(value: unknown, label: string): string | null {
  if (value == null || value === '') return null
  if (typeof value !== 'string' || value.trim().length > 300) throw new RepresentationError(`Invalid ${label}`)
  return value.trim() || null
}

/** Resolve both relationships inside the caller's serializable transaction. Never auto-merge names. */
export async function resolveRepresentation(
  tx: Prisma.TransactionClient,
  input: Record<string, unknown>,
  type: string,
  writerId?: string,
) {
  const links: { agentId?: string | null; managerId?: string | null } = {}
  for (const [field, nested, role] of [
    ['agentId', 'newAgent', 'AGENT'], ['managerId', 'newManager', 'MANAGER'],
  ] as const) {
    if (!(field in input) && !input[nested]) continue
    const id = optionalText(input[field], role.toLowerCase())
    if (type !== 'WRITER' && (id || input[nested])) throw new RepresentationError('Only writers can have an agent or manager')
    if (id && input[nested]) throw new RepresentationError(`Choose an existing ${role.toLowerCase()} or create one, not both`)
    if (id) {
      if (id === writerId) throw new RepresentationError('A writer cannot represent themselves')
      const rep = await tx.contact.findUnique({ where: { id }, select: { type: true } })
      if (!rep || rep.type !== role) throw new RepresentationError(`Select an existing ${role.toLowerCase()} contact`)
      links[field] = id
    } else if (input[nested]) {
      const raw = input[nested]
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new RepresentationError('Invalid representative details')
      const details = raw as Record<string, unknown>
      const name = optionalText(details.name, 'name')
      const email = optionalText(details.email, 'email')?.toLowerCase() || null
      const phone = optionalText(details.phone, 'phone')
      if (!name) throw new RepresentationError('Representative name is required')
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new RepresentationError('Enter a valid representative email')
      const duplicate = await tx.contact.findFirst({ where: { OR: [
        { name: { equals: name, mode: 'insensitive' } },
        ...(email ? [{ email: { equals: email, mode: 'insensitive' as const } }] : []),
      ] }, select: { id: true } })
      if (duplicate) throw new RepresentationError('A contact with this name or email already exists. Select the existing contact, or review its contact type before linking.', 409)
      let companyId = optionalText(details.companyId, 'company')
      if (companyId) {
        if (!await tx.company.findUnique({ where: { id: companyId }, select: { id: true } })) throw new RepresentationError('Select an existing company')
      } else {
        // Preserve the existing New Contact form's free-text company workflow,
        // but store it as a real company relationship, not the role/vibe field.
        const company = optionalText(details.company, 'company')
        if (company) {
          const matches = await tx.company.findMany({ where: { name: { equals: company, mode: 'insensitive' } }, select: { id: true }, take: 2 })
          if (matches.length > 1) throw new RepresentationError('Multiple companies have this name. Select the company on the representative contact first.', 409)
          companyId = matches[0]?.id || (await tx.company.create({ data: { name: company, type: 'AGENCY' } })).id
        }
      }
      const rep = await tx.contact.create({ data: { type: role, name, email, phone, companyId } })
      links[field] = rep.id
    } else {
      links[field] = null
    }
  }
  return links
}

export function representationFailure(error: unknown): { error: string; status: number } | null {
  if (error instanceof RepresentationError) return { error: error.message, status: error.status }
  if (error && typeof error === 'object' && 'code' in error && error.code === 'P2034') {
    return { error: 'Another contact change happened at the same time. Refresh and try again.', status: 409 }
  }
  return null
}

/** Keep legacy primary writes consistent with the union used by the representation card. */
export async function prepareRepresentationUpdate(
  tx: Prisma.TransactionClient,
  current: { id: string; type: string; agentId: string | null; managerId: string | null },
  input: Record<string, unknown>,
) {
  const { id } = current
  const type = (input.type || current.type) as string
  if (type !== current.type) {
    const hasWriters = await tx.contact.findFirst({ where: { OR: [{ agentId: id }, { managerId: id }] }, select: { id: true } })
    if (hasWriters || await tx.contactRepresentation.findFirst({ where: { representativeId: id } })) throw new RepresentationError('Unlink represented writers before changing this contact type')
    if (type !== 'WRITER' && (current.agentId || current.managerId || await tx.contactRepresentation.findFirst({ where: { writerId: id } }))) throw new RepresentationError('Unlink the agent and manager before changing this writer’s type')
  }
  const representationInput = { ...input }
  // Legacy role mismatches must not block unrelated edits.
  if (input.agentId === current.agentId && !input.newAgent) delete representationInput.agentId
  if (input.managerId === current.managerId && !input.newManager) delete representationInput.managerId
  const links = await resolveRepresentation(tx, representationInput, type, id)
  for (const [field, role] of [['agentId', 'AGENT'], ['managerId', 'MANAGER']] as const) {
    if (!(field in links) || !current[field] || current[field] === links[field]) continue
    await tx.contactRepresentation.deleteMany({ where: { writerId: id, role, representativeId: current[field]! } })
  }
  return links
}
