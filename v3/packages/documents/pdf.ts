import type { Cell } from '../invoices/pdf-table.ts'
import { wsCart } from '../invoices/ws.ts'
import { gcCart } from '../invoices/gc.ts'
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'

export async function readPDF(data: Uint8Array, ocr: (file: HTMLCanvasElement) => Promise<string>) {
  GlobalWorkerOptions.workerSrc = new URL('./ocr/pdf.worker.min.js', location.href).href
  const task = getDocument({
    data,
    useWorkerFetch: false,
    disableFontFace: true,
    maxImageSize: 16_000_000,
  })
  try {
    const pdf = await task.promise
    let text = ''
    for (let i = 1; i <= Math.min(8, pdf.numPages) && text.length < 20000; i++) {
      const page = await pdf.getPage(i)
      const content = await page.getTextContent()
      for (const item of content.items) if ('str' in item) text += item.str + (item.hasEOL ? '\n' : ' ')
      text += '\n'
      if (i === 1 && !text.trim()) {
        const native = page.getViewport({ scale: 1 })
        const viewport = page.getViewport({
          scale: Math.min(2, 2200 / Math.max(native.width, native.height)),
        })
        const canvas = document.createElement('canvas')
        canvas.width = Math.ceil(viewport.width)
        canvas.height = Math.ceil(viewport.height)
        await page.render({ canvas, viewport }).promise
        text += (await ocr(canvas)) + '\n'
      }
      page.cleanup()
    }
    return text.trim().slice(0, 20000)
  } finally {
    await task.destroy()
  }
}

export async function renderPage(data: Uint8Array, number: number) {
  GlobalWorkerOptions.workerSrc = new URL('./ocr/pdf.worker.min.js', location.href).href
  const task = getDocument({
    data,
    useWorkerFetch: false,
    disableFontFace: true,
    maxImageSize: 16_000_000,
  })
  try {
    const pdf = await task.promise
    const page = await pdf.getPage(number)
    const native = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({
      scale: Math.min(2, 1800 / Math.max(native.width, native.height)),
    })
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)
    await page.render({ canvas, viewport }).promise
    return { canvas, pages: pdf.numPages }
  } finally {
    await task.destroy()
  }
}

export async function invoiceData(data: Uint8Array) {
  GlobalWorkerOptions.workerSrc = new URL('./ocr/pdf.worker.min.js', location.href).href
  const task = getDocument({ data, useWorkerFetch: false, disableFontFace: true })
  try {
    const pdf = await task.promise
    const attachments = (await pdf.getAttachments()) ?? new Map()
    const invoices: string[] = []
    let xmlCount = 0
    for (const [id, attachment] of attachments) {
      if (!/\.xml$/i.test(attachment.filename)) continue
      if (++xmlCount > 8) throw Error('Zu viele XML-Anhänge.')
      const content = attachment.content ?? (await pdf.getAttachmentContent(id))
      if (!content || content.length > 1000000) throw Error('XML-Anhang fehlt oder überschreitet 1 MB.')
      const text = new TextDecoder('utf-8', { fatal: true }).decode(content)
      if (/<(?:[\w.-]+:)?(?:CrossIndustryInvoice|Invoice)\b/.test(text)) invoices.push(text)
    }
    if (!xmlCount) {
      if (pdf.numPages > 16) throw Error('Für PDF-Tabellen werden höchstens 16 Seiten unterstützt.')
      const pages: Cell[][] = []
      for (let n = 1; n <= pdf.numPages; n++) {
        const page = await pdf.getPage(n)
        const content = await page.getTextContent()
        if (content.items.length > 10000) throw Error('Zu viele Textfelder im PDF.')
        pages.push(
          content.items.flatMap((c) =>
            'str' in c && c.str.trim()
              ? [{ str: c.str.trim(), x: c.transform[4], y: c.transform[5] }]
              : []
          )
        )
        page.cleanup()
      }
      return gcCart(pages) ?? wsCart(pages)
    }
    if (invoices.length !== 1)
      throw Error(
        'Genau eine eingebettete XML-Rechnung bis 1 MB erforderlich. Bei einfachen PDFs bitte CSV oder XML verwenden.'
      )
    return invoices[0]
  } finally {
    await task.destroy()
  }
}
