type BankResult = {
  tx?: {
    datum: string
    betrag: number
    eingang: boolean
    zweck: string
    partner: string
    fruehererPartner?: string
    kontoHint?: string
  }[]
  fehler?: string
  uebersprungen?: number
}
type FxValues = { fwBetrag: number; kursStichtag: number; buchwertEur: number }
type Account = { nr: string; name: string; seite: string; kat?: string; pos?: string }
type Position = {
  art?: string
  id: string
  nr: string
  label: string
  auto?: boolean
  formel?: string[]
  kinder?: Position[]
}
type Output = { xml: string; warnungen: string[] }
type Options = {
  valued: Set<string>
  mandatory: string[]
  parents: Map<string, string[]>
  forbidden: string[]
  detail: Record<string, number>
  fiscal: ReturnType<typeof import('../accounting/fiscal.ts').fiscal>
  assets: import('../accounting/fiscal.ts').AssetColumn[]
  taxonomy: '6.9' | '6.10'
  version: string
  legal: string
  balances: { nr: string; name: string; tag: string; amount: number }[]
}
type ReceiptOptions = { receiptNumber: boolean; receiptPosition: boolean }
declare const legacy: {
  importLog: {
    bankAbgleich<T extends { sourceId?: string }>(
      existing: readonly T[],
      key: (row: T) => string
    ): (rows: readonly T[]) => ('neu' | 'vorhanden' | 'wiederholt')[]
  }
  booking: {
    decodeBank(bytes: ArrayBuffer | Uint8Array, format: 'csv' | 'mt940' | 'camt' | 'ibkr'): string
  }
  receipts: {
    fromFeatures(f: Record<string, boolean>): ReceiptOptions
    project(b: Record<string, unknown>, o: ReceiptOptions): Record<string, unknown>
  }
  invoices: {
    buchungsdatum(r: unknown): string
    pruefeVergabe(old: unknown, next: unknown, all: unknown[], current?: boolean): void
    buchungenAusRechnung(
      invoice: {
        nummer: string
        datum: string
        art: string
        positionen: { menge: number; einzelpreis: number; ustSatz: number }[]
      },
      stamp: string
    ): { id: string; datum: string; text: string; soll: string; haben: string; betrag: number }[]
    konten(
      kind:
        | 'NORMAL'
        | 'INNERGEM_LIEFERUNG'
        | 'REVERSE_CHARGE_13b'
        | 'INNERGEM_LEISTUNG'
        | 'KLEINUNTERNEHMER_19'
        | 'STEUERFREI_§4'
        | 'STEUERFREI_§4_OHNE_VST',
      rate: number
    ): { erlos: string; ust: string | null }
  }
  fx: {
    eingabe(amount: string, rate: string, book: string): FxValues | null
    stichtagsbewertung(
      input: FxValues & { art: 'vermoegen' | 'schulden'; restlaufzeitMonate: number }
    ): {
      stichtagswertEur: number
      delta: number
      guvWirkung: number
      begruendung: string
    }
  }
  glossary: {
    erklaerung(nr: string): string | null
    nummern(): string[]
    suche(accounts: Account[], query: string, limit?: number): { treffer: Account[]; gesamt: number }
  }
  datev: {
    splitCsv(line: string, strict?: boolean): string[] | null
    automatik(nr: string): { art: 'USt' | 'VSt' | 'kombi'; satz: number | null } | null
    erzeuge(a: unknown, u: unknown, options?: ReceiptOptions): string
    vergleichsinhalt(text: string): string
    belegHinweis(b: Record<string, unknown>, options: ReceiptOptions): string
    parse(
      text: string,
      options?: ReceiptOptions
    ): {
      fehler?: string
      buchungen?: {
        datum: string
        betrag: number
        soll: string
        haben: string
        text: string
        belegnummer?: string
        belegposition?: string
      }[]
    }
  }
  cii: { render(i: unknown, u: unknown): string }
  ubl: {
    STEUERLOGIK: Record<string, { code: string; hinweis: string }>
    exportProblem(i: unknown, u: unknown): string
    ausfuhrFehler(land?: string): string
    lieferlandEU(land?: string): boolean
    euFehler(goods: boolean, buyer?: string, seller?: string, country?: string): string
    render(i: unknown, u: unknown): string
    pruefe(i: unknown, u: unknown): { ok: boolean; fehler: string[] }
    positionsNetto(menge: number, preis: number): number
    summen(i: unknown): {
      brutto: number
      agg: { gruppen: Record<string, { satz: number; netto: number; ust: number }> }
    }
  }
  statements: { erzeuge: (u: unknown, a: unknown, r: unknown, lib: unknown) => Promise<Uint8Array> }
  positions: { AKTIVA: Position[]; PASSIVA: Position[]; guvSchema: (v: string) => Position[] }
  taxonomy: {
    forVersion(edition: '6.9' | '6.10'): {
      STAND: string
      BILANZ: Record<string, string>
      KAPITAL: Record<string, string>
      GUV: Record<string, string>
      GUV_SUMMEN: Record<string, { el: string }[]>
    }
    KAPITAL: { gezeichnet: string; nichtEingefordert: string; eingefordertesKapital: string }
    VERSION: string
    bilanzElement: (id: string) => string | null
    guvFakten(
      method: string,
      schema: Position[],
      values: Record<string, number>
    ): { el: string; wert: number; summe?: boolean }[]
    guvElement: (id: string) => string | null
  }
  xbrl: {
    erzeugeXBRL: (u: unknown, a: unknown, o: Options) => Output
    erzeugeEBilanz: (u: unknown, a: unknown, o: Options) => Output
  }
  calc: {
    num: (v: unknown) => number
    buchungsbetrag: (v: unknown) => number
    skontoAnteile: (cents: number, groups: { rate: number; gross: number }[]) => number[]
    eingabeCent: (value: string) => number
    eingabeBetrag: (value: unknown) => number
    pruefe: (a: unknown) => { meldungen: { stufe: string; text: string }[] }

    berechne(a: unknown): {
      bilanz: {
        aktiva: Record<string, number>
        passiva: Record<string, number>
        fehlbetrag: number
        eingefordertesKapitalOffen: number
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
    standardKonto(n: string): Account | null
    kontoFinderMit(own: unknown[], aliases?: unknown): (n: string) => Account | undefined
    kontoFinden(n: string): Account | undefined
    KONTEN: Account[]
    alleKonten(): Account[]
  }
  transfer: {
    anschaffungsJahr(a: unknown, opt: unknown): number
    abgangsJahr(a: unknown, opt: unknown): number
    afaImJahr(a: unknown, year: number, opt: unknown): { afa: number; teilwert?: number }
    afaKumuliert(a: unknown, year: number, opt: unknown): number
    ausweis(
      konto: Account,
      saldo: number,
      ustSaldo?: number
    ): { seite: string; pos: string; umgegliedert: boolean } | null
    ustNetto(s: Record<string, { soll?: number; haben?: number }>, own?: unknown[]): number
    ustVerrechnung(konto: Account | undefined): boolean
    salden2werte(
      s: unknown,
      opts: unknown
    ): {
      aktiva: object
      passiva: object
      guv: object
      fehler: string[]
      kapitalGezeichnet: number | null
      kapitalNichtEingefordert: number
    }
  }
  templates: { verbucht: (template: unknown, date: string) => void }
  validate: {
    pruefe(
      b: unknown,
      context?: { kontoFinden: (n: string) => Account | undefined }
    ): { fehler: string[]; warnungen: string[] }
  }
  tax: {
    sperrgrund(a: unknown, firma?: unknown): string
    soli(basis: number): number
    verwendungsFehler(
      firma: unknown,
      ab: unknown,
      erg: number,
      s: unknown,
      bilanz?: { eigenkapital: number }
    ): string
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
  fileJournal: { kurzinfo(a: unknown): Record<string, unknown> }
  dates: {
    naechsteFristen(
      u: unknown,
      a: unknown,
      today: string
    ): {
      frist: string
      titel: string
      restTage: number
      art: string
      ampel: string
      paragraph: string
      sprung: unknown
      uebermittlung: unknown
    }[]
    uebermittlungFuer(art: string): { text: string; link?: string; linkText?: string } | null
    ustvaFrist(
      to: string,
      o: { dauerfrist: boolean }
    ): { frist: string; verschoben: boolean; paragraph: string } | null
  }
  ustid: { pruefeWIdNrBilanz(value: string): boolean }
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
    traegtBei(
      kz: string,
      debit: string,
      credit: string,
      o?: { kleinunternehmer?: boolean; eigeneKonten?: unknown[] }
    ): boolean
    ERLOES_19: string[]
    ERLOES_7: string[]
  }
  audit: {
    firma(old: unknown, next: unknown, mandant: string): void
    fortschreiben(rows: unknown[]): string
    pruefeStand(old: unknown, next: unknown, mandant: string): void
    pruefeImport(book: unknown): number
    sha256(s: string): string
    pruefe(b: unknown[]): { ok: boolean; bruchId: string | null; ohneHash: number }
  }
  mt940: { parse(s: string): BankResult }
  files: {
    eingangsZeilen(
      r: unknown,
      opt: unknown
    ): { fehler?: string; buchungen?: { datum: string; soll: string; haben: string; betrag: number }[] }
    bankSteuerFehler(account: string, incoming: boolean, rate: number): string
    bankBuchungen(
      row: { eingang: boolean; betrag: number; zweck: string },
      options: { bankKonto?: string; konto: string; satz: number }
    ): { soll: string; haben: string; betrag: number; text: string }[]
    parseCamt(s: string): BankResult
    parseIbkrFlex(s: string): BankResult
  }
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
