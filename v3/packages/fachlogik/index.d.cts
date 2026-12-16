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
  uebersprungen?: number
}
type Account = { nr: string; name: string; seite: string; kat?: string; pos?: string }
type Position = {
  id: string
  nr: string
  label: string
  auto?: boolean
  formel?: string[]
  kinder?: Position[]
}
type Output = { xml: string; warnungen: string[] }
type Options = {
  taxonomy: '6.9' | '6.10'
  version: string
  legal: string
  balances: { nr: string; name: string; tag: string; amount: number }[]
}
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
  statements: { erzeuge: (u: unknown, a: unknown, r: unknown, lib: unknown) => Promise<Uint8Array> }
  positions: { AKTIVA: Position[]; PASSIVA: Position[]; guvSchema: (v: string) => Position[] }
  taxonomy: {
    KAPITAL: { nichtEingefordert: string }
    VERSION: string
    bilanzElement: (id: string) => string | null
    guvElement: (id: string) => string | null
  }
  xbrl: {
    erzeugeXBRL: (u: unknown, a: unknown, o: Options) => Output
    erzeugeEBilanz: (u: unknown, a: unknown, o: Options) => Output
  }
  calc: {
    num: (v: unknown) => number
    pruefe: (a: unknown) => { meldungen: { stufe: string; text: string }[] }

    berechne(a: unknown): {
      bilanz: {
        aktiva: Record<string, number>
        passiva: Record<string, number>
        summeAktiva: number
        summePassiva: number
        differenz: number
        ausgeglichen: boolean
      }
      guv: { jahresergebnis: number; werte: Record<string, number> }
    }
  }
  accounts: {
    KAT_GUV: Record<string, Record<string, string>>
    kontoFinden(n: string): Account | undefined
    KONTEN: Account[]
  }
  transfer: {
    ausweis(
      konto: Account,
      saldo: number,
      ustSaldo?: number
    ): { seite: string; pos: string; umgegliedert: boolean } | null
    ustNetto(s: Record<string, { soll?: number; haben?: number }>): number
    ustVerrechnung(konto: Account | undefined): boolean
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
    uebermittlungFuer(art: string): { text: string; link?: string; linkText?: string } | null
    ustvaFrist(
      to: string,
      o: { dauerfrist: boolean }
    ): { frist: string; verschoben: boolean; paragraph: string } | null
  }
  ustva: {
    berechne(
      b: { datum: string; soll: string; haben: string; betrag: number }[],
      from: string | null,
      to: string | null,
      o?: object
    ): Record<string, number> & {
      gesperrt: boolean
      sperrgrund: string
      nichtZugeordnet: string[]
      hinweise: string[]
    }
    KONTEN_JE_KZ: Record<string, string[]>
    traegtBei(kz: string, debit: string, credit: string, o?: { kleinunternehmer?: boolean }): boolean
    ERLOES_19: string[]
    ERLOES_7: string[]
  }
  audit: {
    pruefeImport(book: unknown): number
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
      mandanten: Record<string, unknown>[]
      unternehmen: Record<string, unknown>[]
      abschluesse: Record<string, unknown>[]
    }
  }
}
export = legacy
