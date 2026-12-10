import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { requireApiAuth, isAuthResponse } from '@/lib/api-auth'
import { materialPreviewKind, readMaterialPreview } from '@/lib/material-preview'
import { contentDispositionFilename } from '@/lib/file-storage'

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireApiAuth()
  if (isAuthResponse(session)) return session
  const { id } = await params
  const material = await prisma.material.findUnique({ where: { id }, select: { filename: true, fileUrl: true } })
  if (!material) return NextResponse.json({ error: 'Material not found' }, { status: 404 })
  if (materialPreviewKind(material.filename) !== 'pdf') return NextResponse.json({ error: 'Inline preview is available only for PDF files' }, { status: 415 })
  try {
    const bytes = await readMaterialPreview(material.fileUrl, 25 * 1024 * 1024)
    if (!bytes.subarray(0, 1024).includes(Buffer.from('%PDF-'))) throw new Error('Invalid PDF')
    return new NextResponse(new Uint8Array(bytes), { headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': contentDispositionFilename(material.filename),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "frame-ancestors 'self'",
    } })
  } catch {
    return NextResponse.json({ error: 'Preview unavailable. Use Download original to open the file on your device.' }, { status: 422 })
  }
}
