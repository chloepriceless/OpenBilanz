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

export async function invoiceXML(data: Uint8Array) {
  GlobalWorkerOptions.workerSrc = new URL('./ocr/pdf.worker.min.js', location.href).href
  const task = getDocument({ data, useWorkerFetch: false, disableFontFace: true })
  try {
    const pdf = await task.promise
    const attachments = (await pdf.getAttachments()) as Record<
      string,
      { filename: string; content: Uint8Array }
    > | null
    const invoices = Object.values(attachments ?? {})
      .filter((x) => /\.xml$/i.test(x.filename) && x.content.length <= 1000000)
      .map((x) => new TextDecoder('utf-8', { fatal: true }).decode(x.content))
      .filter((text) => /<(?:[\w.-]+:)?(?:CrossIndustryInvoice|Invoice)\b/.test(text))
    if (invoices.length !== 1)
      throw Error(
        'Genau eine eingebettete XML-Rechnung bis 1 MB erforderlich. Bei einfachen PDFs bitte CSV oder XML verwenden.'
      )
    return invoices[0]
  } finally {
    await task.destroy()
  }
}
