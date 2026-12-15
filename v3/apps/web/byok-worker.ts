import { explainDirect, type Connection, type Summary } from '../../packages/reporting/byok.ts'

// Never forward provider response bodies, stack traces or credentials on a failed request.
self.onmessage = async (e: MessageEvent<{ connection: Connection; report: Summary }>) => {
  try {
    self.postMessage({ text: await explainDirect(e.data.connection, e.data.report) })
  } catch (e) {
    const reason = e instanceof Error ? e.message : ''
    self.postMessage({
      error:
        reason === '401' || reason === '403'
          ? 'Zugriff abgelehnt. Prüfe deinen Schlüssel und die Berechtigung für Browseranfragen.'
          : reason === '429'
            ? 'Anfragelimit erreicht. Prüfe dein Kontingent beim Anbieter.'
            : reason === '400' || reason === '404'
              ? 'Modell oder Anfrage wurde abgelehnt. Prüfe die Modell-ID.'
              : 'Keine Erklärung erhalten. Prüfe Verbindung, Modell und Browserfreigabe beim Anbieter.',
    })
  }
}
