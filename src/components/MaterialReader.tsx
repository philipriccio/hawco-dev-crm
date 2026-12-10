'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'

export function MaterialReader({ children }: { children: ReactNode }) {
  const reader = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const sync = () => {
      const active = document.fullscreenElement === reader.current
      setFullscreen(active)
      if (!active) toggle.current?.focus()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && document.fullscreenElement === reader.current) {
        void document.exitFullscreen().catch(() => setError('Use your browser’s full-screen exit control to return.'))
      }
    }
    document.addEventListener('fullscreenchange', sync)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('fullscreenchange', sync)
      document.removeEventListener('keydown', escape)
    }
  }, [])

  async function toggleFullscreen() {
    setError(null)
    try {
      if (document.fullscreenElement === reader.current) await document.exitFullscreen()
      else if (reader.current?.requestFullscreen) await reader.current.requestFullscreen()
      else setError('Full screen is not supported in this browser. You can still read or download the document.')
    } catch {
      setError('Full screen could not be opened or closed. Please try again, or use your browser’s full-screen control.')
    }
  }

  return <div ref={reader} className={fullscreen ? 'flex h-dvh w-full flex-col overflow-hidden bg-white p-3 sm:p-5' : ''}>
    <div className="mb-3 flex shrink-0 flex-wrap items-center justify-end gap-3">
      {fullscreen && <span className="text-sm text-slate-600">Press Esc to exit full screen</span>}
      <button ref={toggle} type="button" onClick={toggleFullscreen} aria-pressed={fullscreen} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
        {fullscreen ? 'Exit full screen' : 'Full screen'}
      </button>
    </div>
    {error && <p role="alert" className="mb-3 text-sm text-red-700">{error}</p>}
    <div className={fullscreen ? 'min-h-0 flex-1 overflow-auto [&_object]:h-[calc(100dvh-15rem)] [&_object]:min-h-0' : ''}>{children}</div>
  </div>
}
