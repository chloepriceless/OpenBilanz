import { attachment, check } from '../core/schema.ts'
export async function scan(file: File, ocr: boolean) {
  check(file.size > 0 && file.size <= 5_000_000, 'Maximal 5 MB je Beleg')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('')
  let binary = ''
  for (let i = 0; i < bytes.length; i += 32000)
    binary += String.fromCharCode(...bytes.slice(i, i + 32000))
  const mime = file.type
  check(
    (mime === 'application/pdf' && binary.startsWith('%PDF-')) ||
      (mime === 'image/png' && bytes[0] === 137 && binary.slice(1, 4) === 'PNG') ||
      (mime === 'image/jpeg' && bytes[0] === 255 && bytes[1] === 216),
    'PDF, JPEG oder PNG auswählen'
  )
  let text = ''
  async function recognize(file: File | HTMLCanvasElement) {
    const { createWorker } = await import('tesseract.js')
    const base = new URL('./ocr/', location.href).href
    const worker = await createWorker('deu', 1, {
      workerPath: base + 'worker.min.js',
      corePath: base + 'tesseract-core-lstm.wasm.js',
      langPath: base.replace(/\/$/, ''),
      workerBlobURL: false,
      cacheMethod: 'none',
    })
    try {
      return (await worker.recognize(file)).data.text.slice(0, 20000)
    } finally {
      await worker.terminate()
    }
  }
  if (ocr) {
    try {
      text =
        mime === 'application/pdf'
          ? await (await import('./pdf.ts')).readPDF(bytes, recognize)
          : await recognize(file)
    } catch {
      throw Error('Texterkennung fehlgeschlagen. Prüfe die Datei oder speichere sie ohne Erkennung.')
    }
  }
  return attachment.parse({ hash, name: file.name, mime, base64: btoa(binary), text })
}
