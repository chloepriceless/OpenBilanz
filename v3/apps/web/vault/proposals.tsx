import { useState } from 'react'
import { Button } from '../../../packages/ui/index.tsx'
import type { Suggestion, Pointer } from '../../../packages/vault/types.ts'
import type { Vault } from './client.ts'
import { useTask } from './common.tsx'
export function Proposals({
  rows,
  vault,
  reload,
  files,
}: {
  rows: Suggestion[]
  files: { name: string; p: Pointer }[]
  vault: Vault
  reload: () => Promise<void>
}) {
  const { busy, run, error } = useTask()
  const [preview, set] = useState<{ id: string; text: string }>()
  if (!rows.length) return null
  const { owner } = vault.principal
  return (
    <section>
      <h2>Teamvorschläge · {rows.length}</h2>
      {error}
      {rows.map((r) => {
        const file = files.find((v) => v.p.box === r.box)
        return (
          <div key={r.id} className="vk-transfer">
            <b>{file?.name ?? 'Arbeitsbereich gesperrt'}</b>
            <p>
              Konto {r.uid.slice(0, 8)} · Stand {r.seq}
            </p>
            {file && file.p.seq !== r.seq && (
              <p>Der Stand hat sich geändert. Vor der Übernahme erneut prüfen.</p>
            )}
            {owner &&
              file &&
              (preview?.id === r.id ? (
                <>
                  <pre style={{ whiteSpace: 'pre-wrap', maxHeight: 280, overflow: 'auto' }}>
                    {preview.text}
                  </pre>
                  <Button
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        await vault.accept(r, file.p)
                        set(undefined)
                        await reload()
                      })
                    }
                  >
                    Als Entwurf übernehmen
                  </Button>
                </>
              ) : (
                <Button
                  disabled={busy}
                  onClick={() =>
                    run(async () =>
                      set({ id: r.id, text: JSON.stringify(await vault.proposal(r), null, 2) })
                    )
                  }
                >
                  Vorschlag prüfen
                </Button>
              ))}
            <Button
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await vault.call('discardSuggestion', { id: r.id })
                  await reload()
                })
              }
            >
              {owner ? 'Ablehnen' : 'Zurückziehen'}
            </Button>
          </div>
        )
      })}
    </section>
  )
}
