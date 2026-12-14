import { corrections, monthOf } from '../../packages/accounting/seal.ts'
import { useState } from 'react'
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type SortingState,
  type ColumnDef,
} from '@tanstack/react-table'
import { ArrowDownToLine, ArrowUpDown, SlidersHorizontal } from 'lucide-react'
import { Button, day, download, money } from '../../packages/ui/index.tsx'
import { csv, report } from '../../packages/reporting/index.ts'
import { missing } from '../../packages/accounting/index.ts'
import type { State, Entry } from '../../packages/core/schema.ts'
import { months } from './months.ts'
export function Journal({
  s,
  choose,
  month,
  search,
  onlyMissing,
}: {
  s: State
  choose: (e: Entry) => void
  month: number
  search: string
  onlyMissing: boolean
}) {
  const [q, setQ] = useState(search),
    [m, setM] = useState(month),
    [miss, setMiss] = useState(onlyMissing),
    [account, setAccount] = useState(''),
    [config, setConfig] = useState(false)
  const [sorting, setSorting] = useState<SortingState>([{ id: 'date', desc: true }])
  const reversed = corrections(s)
  const [onlyReversed, setReversed] = useState(false)
  const data = report(s, { search: q, month: m, account }).filter(
    (e) => (!onlyReversed || reversed.has(e.id)) && (!miss || missing(e))
  )
  const columns: ColumnDef<Entry>[] = [
    { accessorKey: 'date', header: 'Datum', cell: (c) => day(String(c.getValue())) },
    {
      accessorKey: 'text',
      header: 'Buchungstext',
      cell: (c) => (
        <button className="jump" onClick={() => choose(c.row.original)}>
          {String(c.getValue())}
          {reversed.has(c.row.original.id) && (
            <span className="badge">{c.row.original.reversalOf ? 'Storno' : 'Storniert'}</span>
          )}
        </button>
      ),
    },
    {
      id: 'status',
      header: 'Status',
      accessorFn: (e) =>
        s.seals.some((x) => x.month === monthOf(e.date))
          ? 'Festgeschrieben'
          : s.closed.includes(monthOf(e.date)) || e.locked
            ? 'Gesperrt'
            : 'Gebucht',
    },
    { accessorKey: 'debit', header: 'Soll' },
    { accessorKey: 'credit', header: 'Haben' },
    {
      id: 'proof',
      accessorFn: (e) => (e.reversalOf ? 'Original' : missing(e) ? 'Fehlt' : 'Vorhanden'),
      header: 'Beleg',
    },
    { accessorKey: 'cents', header: 'Betrag', cell: (c) => <b>{money(Number(c.getValue()))}</b> },
  ]
  const table = useReactTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    state: { sorting },
    onSortingChange: setSorting,
    autoResetPageIndex: false,
  })
  return (
    <section>
      <div className="tools">
        <input
          type="search"
          aria-label="Journal durchsuchen"
          placeholder="Text oder Konto suchen"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select aria-label="Monat" value={m} onChange={(e) => setM(+e.target.value)}>
          <option value={0}>Alle Monate</option>
          {months.map((x, i) => (
            <option key={x} value={i + 1}>
              {x}
            </option>
          ))}
        </select>
        <select aria-label="Konto" value={account} onChange={(e) => setAccount(e.target.value)}>
          <option value="">Alle Konten</option>
          {[...new Set(s.entries.flatMap((e) => [e.debit, e.credit]))].sort().map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
        <Button aria-pressed={miss} onClick={() => setMiss(!miss)}>
          Ohne Beleg
        </Button>
        <Button aria-pressed={onlyReversed} onClick={() => setReversed(!onlyReversed)}>
          Stornos
        </Button>
        <Button onClick={() => setConfig(!config)}>
          <SlidersHorizontal />
          Spalten
        </Button>
        <Button
          onClick={() =>
            download(csv(table.getRowModel().rows.map((r) => r.original)), 'Journal.csv', 'text/csv')
          }
        >
          <ArrowDownToLine />
          CSV
        </Button>
      </div>
      {config && (
        <div className="tools">
          {table.getAllLeafColumns().map((c) => (
            <label key={c.id} className="check">
              <input
                type="checkbox"
                checked={c.getIsVisible()}
                disabled={c.id === 'text'}
                onChange={c.getToggleVisibilityHandler()}
              />
              {String(c.columnDef.header)}
              <button
                aria-label={'Spalte ' + c.id + ' nach vorne'}
                onClick={() =>
                  table.setColumnOrder([
                    c.id,
                    ...table
                      .getAllLeafColumns()
                      .map((x) => x.id)
                      .filter((x) => x !== c.id),
                  ])
                }
              >
                ←
              </button>
            </label>
          ))}
        </div>
      )}
      <p>
        {data.length} von {s.entries.length} Buchungen
      </p>
      <div className="scroll">
        <table>
          <thead>
            {table.getHeaderGroups().map((g) => (
              <tr key={g.id}>
                {g.headers.map((h) => (
                  <th key={h.id}>
                    <button onClick={h.column.getToggleSortingHandler()}>
                      {String(h.column.columnDef.header)}
                      {h.column.getIsSorted() ? (
                        h.column.getIsSorted() === 'asc' ? (
                          ' ↑'
                        ) : (
                          ' ↓'
                        )
                      ) : (
                        <ArrowUpDown />
                      )}
                    </button>
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((r) => (
              <tr key={r.id}>
                {r.getVisibleCells().map((c) => (
                  <td key={c.id}>{flexRender(c.column.columnDef.cell, c.getContext())}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
