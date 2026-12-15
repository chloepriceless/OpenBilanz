export const rates = { Solo: 999, Business: 1999, Professional: 2999 } as const
export type Tier = keyof typeof rates
export const extraRates = { Solo: 299, Business: 399, Professional: 499 } satisfies Record<Tier, number>
export const includedCompanies = 3
export const companyRate = 999
export const maxCompanies = 200
export const maxUsers = 100
export type Tariff = { tier: Tier; users: number; companies?: number }
export type TierRequest = { name: Tier; requested: string; users?: number; companies?: number }

export function requestedTariff(r: TierRequest): Tariff {
  return {
    tier: r.name,
    users: r.users ?? 1,
    ...(r.companies === undefined ? {} : { companies: r.companies }),
  }
}
export function validTariff({ tier, users, companies }: Tariff) {
  return (
    Object.hasOwn(rates, tier) &&
    Number.isInteger(users) &&
    users >= 1 &&
    users <= maxUsers &&
    (companies === undefined ||
      (tier === 'Professional' &&
        Number.isInteger(companies) &&
        companies >= 1 &&
        companies <= maxCompanies))
  )
}

type PriceLine = { code: string; label: string; quantity: number; unit: number }
export function priceLines(t: Tariff): PriceLine[] {
  if (!validTariff(t)) throw Error('Tarif, Benutzer und Firmenanzahl prüfen.')
  const { tier, users, companies = includedCompanies } = t
  const lines: PriceLine[] = [{ code: tier, label: tier, quantity: 1, unit: rates[tier] }]
  if (users > 1)
    lines.push({
      code: tier + 'User',
      label: 'Zusatzbenutzer',
      quantity: users - 1,
      unit: extraRates[tier],
    })
  if (tier === 'Professional' && companies > includedCompanies)
    lines.push({
      code: 'ProfessionalCompany',
      label: companies === includedCompanies + 1 ? 'Zusatzfirma' : 'Zusatzfirmen',
      quantity: companies - includedCompanies,
      unit: companyRate,
    })
  return lines
}
export function monthly(t: Tariff) {
  return priceLines(t).reduce((sum, line) => sum + line.quantity * line.unit, 0)
}
export function companyLabel(t: Tariff) {
  if (t.tier !== 'Professional') return ''
  const count = t.companies ?? includedCompanies
  return ' · ' + count + (count === 1 ? ' Firma' : ' Firmen')
}
