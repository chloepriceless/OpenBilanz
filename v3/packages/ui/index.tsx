import * as Dialog from '@radix-ui/react-dialog'
import { X, ArrowRight } from 'lucide-react'
import { twMerge } from 'tailwind-merge'
import { clsx } from 'clsx'
import type { ReactNode, ComponentProps } from 'react'
export function Button({ className, ...props }: ComponentProps<'button'>) {
  return <button type="button" className={twMerge(clsx('btn', className))} {...props} />
}
export function Panel({
  title,
  children,
  onClose,
  page = false,
}: {
  page?: boolean
  title: string
  children: ReactNode
  onClose: () => void
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(v) => {
        if (!v) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="veil" />
        <Dialog.Content aria-describedby={undefined} className={page ? 'panel document-page' : 'panel'}>
          <div className="row">
            <Dialog.Title>
              {page && <small>OpenBilanz / Rechnungen</small>}
              {title}
            </Dialog.Title>
            <Dialog.Close asChild>
              <Button aria-label="Schließen">
                {page && 'Zurück'}
                <X size={17} />
              </Button>
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
export function Jump({ text, onClick }: { text: string; onClick: () => void }) {
  return (
    <button className="jump" onClick={onClick}>
      {text}
      <ArrowRight size={15} />
    </button>
  )
}
export const money = (cents: number) =>
  new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(cents / 100)
export const day = (date: string) => date.split('-').reverse().join('.')
export function download(data: BlobPart, name: string, type = 'application/json') {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([data], { type }))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 3000)
}
