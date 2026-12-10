import { notFound, redirect } from 'next/navigation'
import { getSession } from '@/lib/auth'
import { prisma } from '@/lib/db'
import { extractDocumentText, materialPreviewKind, readMaterialPreview } from '@/lib/material-preview'
import { MaterialReader } from '@/components/MaterialReader'
import { PdfMaterialPreview } from '@/components/PdfMaterialPreview'

export const dynamic = 'force-dynamic'

export default async function MaterialViewer({ params }: { params: Promise<{ id: string }> }) {
  if (!await getSession()) redirect('/login')
  const { id } = await params
  const material = await prisma.material.findUnique({ where: { id }, select: { title: true, filename: true, fileUrl: true } })
  if (!material) notFound()
  const kind = materialPreviewKind(material.filename)
  let text: string | null = null
  let error: string | null = null
  if (kind === 'docx' || kind === 'text') {
    try {
      text = await extractDocumentText(await readMaterialPreview(material.fileUrl, 10 * 1024 * 1024), kind)
    } catch {
      error = 'We couldn’t create a readable preview of this file. Download the original to open it on your device.'
    }
  } else if (kind === 'unsupported') {
    error = 'A preview isn’t available for this file format. Download the original to open it on your device.'
  }
  return <main className="mx-auto w-full max-w-6xl p-4 sm:p-6">
    <MaterialReader><header data-reader-chrome className="mb-4 flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0 flex-1"><h1 className="break-words text-2xl font-semibold text-slate-900">{material.title}</h1><p className="break-all text-sm text-slate-600">{material.filename}</p></div>
      <a href={`/api/materials/${id}/download`} className="shrink-0 rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800">Download original</a>
    </header>
    {error ? <p role="status" className="rounded-lg border border-slate-200 bg-white p-6 text-slate-700">{error}</p> : kind === 'pdf' ? <PdfMaterialPreview key={id} id={id} title={material.title} /> : <>
      {kind === 'docx' && <p data-reader-chrome className="mb-3 text-sm text-slate-600">Text preview — original formatting and images are available in the download.</p>}
      <article className="whitespace-pre-wrap break-words rounded-lg border border-slate-200 bg-white p-5 leading-relaxed text-slate-900 sm:p-10">{text}</article>
    </>}
  </MaterialReader></main>
}
