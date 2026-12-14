import { ChevronDown } from 'lucide-react'
import { useId, useState } from 'react'

type Option = { id: string; title: string; detail: string }
export function DocumentPicker({
  label,
  value,
  options,
  onText,
  select,
  empty,
  placeholder,
}: {
  label: string
  value: string
  options: Option[]
  onText: (v: string) => void
  select: (id: string) => void
  empty: string
  placeholder: string
}) {
  const id = useId()
  const [open, show] = useState(false)
  const [query, filter] = useState('')
  const [index, focus] = useState(-1)
  const items = options.filter((o) =>
    (o.title + ' ' + o.detail).toLowerCase().includes(query.trim().toLowerCase())
  )
  function reset() {
    show(false)
    focus(-1)
    filter('')
  }
  function choose(item: Option) {
    reset()
    select(item.id)
  }
  return (
    <div className="document-picker">
      <label htmlFor={id}>{label}</label>
      <div>
        <input
          id={id}
          role="combobox"
          required
          value={value}
          placeholder={placeholder}
          autoComplete="off"
          aria-expanded={open}
          aria-autocomplete="list"
          aria-controls={id + '-menu'}
          aria-activedescendant={open && items[index] ? id + '-' + index : undefined}
          onClick={() => show(true)}
          onFocus={(e) => {
            e.target.select()
            show(true)
          }}
          onBlur={reset}
          onChange={(e) => {
            onText(e.target.value)
            filter(e.target.value)
            focus(-1)
            show(true)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              reset()
            }
            if (e.key === 'Enter' && open && items[index]) {
              e.preventDefault()
              choose(items[index])
            }
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              show(true)
              if (!items.length) return
              const next =
                e.key === 'ArrowDown'
                  ? (index + 1) % items.length
                  : index <= 0
                    ? items.length - 1
                    : index - 1
              focus(next)
              requestAnimationFrame(() =>
                document.getElementById(id + '-' + next)?.scrollIntoView({ block: 'nearest' })
              )
            }
          }}
        />
        <ChevronDown size={16} aria-hidden="true" />
      </div>
      {open && (
        <div
          className="document-options"
          id={id + '-menu'}
          role="listbox"
          aria-label={'Vorschläge für ' + label}
          onMouseDown={(e) => e.preventDefault()}
        >
          {items.map((item, i) => (
            <div
              id={id + '-' + i}
              key={item.id}
              role="option"
              aria-selected={i === index}
              onClick={() => choose(item)}
            >
              <b>{item.title}</b>
              <small>{item.detail}</small>
            </div>
          ))}
          {!items.length && <small>{empty}</small>}
        </div>
      )}
    </div>
  )
}
