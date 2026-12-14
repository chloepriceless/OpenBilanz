import { useState, useRef, useEffect } from 'react'
import { Download, Paperclip, ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from 'lucide-react'
import { Button, Panel, download } from '../../packages/ui/index.tsx'
import type { State } from '../../packages/core/schema.ts'
type Doc = Pick<State['documents'][number], 'base64' | 'name' | 'mime'>
const bytes = (d: Doc) => Uint8Array.from(atob(d.base64), (c) => c.charCodeAt(0))
export function Preview({ d }: { d: Doc }) {
  const ref = useRef<HTMLDivElement>(null)
  const [page, turn] = useState(1),
    [pages, total] = useState(1),
    [zoom, scale] = useState(1),
    [error, fail] = useState(false)
  const pdf = d.mime === 'application/pdf'
  useEffect(() => {
    if (!pdf) return
    let active = true
    const el = ref.current
    el?.replaceChildren()
    import('../../packages/documents/pdf.ts')
      .then((m) => m.renderPage(bytes(d), page))
      .then((result) => {
        if (active) {
          el?.replaceChildren(result.canvas)
          total(result.pages)
        }
      })
      .catch(() => {
        if (active) fail(true)
      })
    return () => {
      active = false
    }
  }, [page, d, pdf])
  return (
    <div>
      <div className="row">
        <div className="tools">
          {pages > 1 && (
            <>
              <Button aria-label="Vorige Seite" disabled={page === 1} onClick={() => turn(page - 1)}>
                <ChevronLeft />
              </Button>
              <small>
                {page} / {pages}
              </small>
              <Button
                aria-label="Nächste Seite"
                disabled={page === pages}
                onClick={() => turn(page + 1)}
              >
                <ChevronRight />
              </Button>
            </>
          )}
          <Button aria-label="Verkleinern" disabled={zoom === 1} onClick={() => scale(zoom - 0.5)}>
            <ZoomOut />
          </Button>
          <Button aria-label="Vergrößern" disabled={zoom === 3} onClick={() => scale(zoom + 0.5)}>
            <ZoomIn />
          </Button>
        </div>
        <Button onClick={() => download(bytes(d), d.name, d.mime)}>
          <Download />
          Datei laden
        </Button>
      </div>
      {error ? (
        <p>Vorschau nicht verfügbar. Du kannst die Originaldatei herunterladen.</p>
      ) : (
        <div className="preview-file" aria-label="Belegvorschau">
          <div style={{ width: zoom * 100 + '%' }} ref={ref}>
            {d.mime === 'application/xml' ? (
              <pre>{new TextDecoder().decode(bytes(d)).slice(0, 20000)}</pre>
            ) : (
              !pdf && (
                <img
                  alt={d.name}
                  onError={() => fail(true)}
                  src={'data:' + d.mime + ';base64,' + d.base64}
                />
              )
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export function DocumentButton({ s, id }: { s: State; id: string }) {
  const [open, show] = useState(false)
  const d = s.documents.find((d) => d.id === id)
  if (!d) return null
  return (
    <>
      <Button className="proof-button" onClick={() => show(true)}>
        <Paperclip />
        {d.name}
      </Button>
      {open && (
        <Panel title={d.name} onClose={() => show(false)}>
          <Preview d={d} />
        </Panel>
      )}
    </>
  )
}
