'use client'

import { useEffect, useState } from 'react'

export function PdfMaterialPreview({ id, title }: { id: string; title: string }) {
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    let objectUrl: string | null = null
    fetch(`/api/materials/${id}/preview`, { signal: controller.signal, cache: 'no-store' })
      .then(async response => {
        if (!response.ok) throw new Error('Preview unavailable')
        const blob = await response.blob()
        if (controller.signal.aborted) return
        objectUrl = URL.createObjectURL(blob)
        setUrl(objectUrl)
      }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [id])
  if (failed) return <p role="status" className="rounded-lg border bg-white p-6">We couldn’t load this preview. Use Download original to open the file on your device.</p>
  if (!url) return <p role="status">Loading preview…</p>
  return <><p data-reader-chrome className="mb-3 text-sm text-slate-600">If your browser cannot display the PDF, use Download original above.</p><object data={`${url}#view=Fit&navpanes=0`} type="application/pdf" aria-label={title} className="h-[75vh] min-h-96 w-full rounded-lg border bg-white"><p className="p-6">Your browser cannot display this PDF. Use Download original above to open it on your device.</p></object></>
}
