import { useState } from 'react'
import { Button } from '../../../packages/ui/index.tsx'

function describe(c: string) {
  if (c === '-') return 'Bindestrich'
  if (c === '_') return 'Unterstrich'
  if (/^[0-9]$/.test(c)) return 'Ziffer ' + c
  if (/^[A-Z]$/.test(c)) return 'Großbuchstabe ' + c
  if (/^[a-z]$/.test(c)) return 'Kleinbuchstabe ' + c
  return 'Ungültiges Zeichen'
}

// Only display a local comparison. No network calls, persistence or automatic key attempts.
export function KeyCheck({
  value,
  replace,
  close,
}: {
  value: string
  replace: (key: string) => void
  close: () => void
}) {
  const [index, select] = useState(0)
  return (
    <section className="vk-key-check">
      <h3>Mit dem Original vergleichen</h3>
      <p>
        Vergleiche die nummerierten Zeichen mit deiner Sicherung. Tippe auf eine Stelle, um sie zu
        korrigieren. Die Markierung zeigt leicht verwechselbare Zeichen.
      </p>
      <div className="vk-letters" translate="no">
        {Array.from(value).map((c, i) => (
          <button
            key={i}
            type="button"
            aria-label={'Stelle ' + (i + 1)}
            aria-pressed={i === index}
            data-confusable={/[1lI0Oo]/.test(c)}
            onClick={() => select(i)}
          >
            <span>{i + 1}</span>
            <b>{c}</b>
          </button>
        ))}
      </div>
      <p>
        Stelle {index + 1} · {describe(value[index])}
      </p>
      <label>
        Zeichen ersetzen
        <input
          key={index}
          maxLength={1}
          placeholder="Ein Zeichen"
          autoCorrect="off"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          data-1p-ignore="true"
          data-lpignore="true"
          value=""
          onChange={(e) => {
            const c = e.target.value
            if (/^[A-Za-z0-9_-]$/.test(c)) replace(value.slice(0, index) + c + value.slice(index + 1))
          }}
        />
      </label>
      <Button onClick={close}>Zeichen ausblenden</Button>
    </section>
  )
}
