type BankResult = {
  tx?: {
    datum: string
    betrag: number
    eingang: boolean
    zweck: string
    partner: string
    kontoHint?: string
  }[]
  fehler?: string
}
type Account = { nr: string; name: string; seite: string; kat?: string }
declare const legacy: {
  datev: {
    erzeuge(a: unknown, u: unknown): string
    parse(text: string): {
      buchungen?: { datum: string; betrag: number; soll: string; haben: string; text: string }[]
    }
  }
  ubl: {
    render(i: unknown, u: unknown): string
    pruefe(i: unknown, u: unknown): { ok: boolean; fehler: string[] }
    summen(i: unknown): { brutto: number }
  }
  calc: {
    berechne(a: unknown): {
      bilanz: { summeAktiva: number; summePassiva: number; differenz: number; ausgeglichen: boolean }
      guv: { jahresergebnis: number; werte: Record<string, number> }
    }
  }
  accounts: { kontoFinden(n: string): Account | undefined; KONTEN: Account[] }
  transfer: {
    salden2werte(
      s: unknown,
      opts: unknown
    ): {
      aktiva: object
      passiva: object
      guv: object
      kapitalGezeichnet: number | null
      kapitalNichtEingefordert: number
    }
  }
  validate: { pruefe(b: unknown): { fehler: string[]; warnungen: string[] } }
  tax: {
    berechne(
      a: unknown,
      profit: { jahresergebnis: number; werte: Record<string, number> }
    ): {
      gesamtsteuer: number
      kst: { betrag: number; soli: number }
      gewst: { betrag: number }
      hinweise: string[]
    }
  }
  dates: {
    naechsteFristen(
      u: unknown,
      a: unknown,
      today: string
    ): { frist: string; titel: string; restTage: number }[]
  }
  audit: {
    sha256(s: string): string
    pruefe(b: unknown[]): { ok: boolean; bruchId: string | null; ohneHash: number }
  }
  mt940: { parse(s: string): BankResult }
  files: { parseCamt(s: string): BankResult; parseIbkrFlex(s: string): BankResult }
  backup: {
    ITERATIONEN: number
    packen(s: unknown, password: string): Promise<Uint8Array>
    entpacken(buf: Uint8Array, password: () => string): Promise<unknown>
  }
  migrate: {
    migriere(s: unknown): {
      unternehmen: Record<string, unknown>[]
      abschluesse: Record<string, unknown>[]
    }
  }
}
export = legacy
