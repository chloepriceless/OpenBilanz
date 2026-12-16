export const rates = { Solo: 999, Business: 1999, Professional: 2999 } as const
export type Tier = keyof typeof rates
export const extraRates = { Solo: 299, Business: 399, Professional: 499 } satisfies Record<Tier, number>
export const includedCompanies = { Solo: 1, Business: 2, Professional: 3 } satisfies Record<
  Tier,
  number
>
export const includedUsers = { Solo: 1, Business: 3, Professional: 3 } satisfies Record<Tier, number>
export const companyRate = 999
export const maxCompanies = 200
export const maxUsers = 100
export const soloMaxUsers = 2
export function soloSeats(t?: Tariff) {
  return t?.tier === 'Solo' ? Math.min(soloMaxUsers, Math.max(includedUsers.Solo, t.users)) : undefined
}
// Booked accounts including the owner. Plans without a tariff keep their individual agreement.
export function seatLimit(t?: Tariff) {
  if (!t) return undefined
  return t.tier === 'Solo' ? soloSeats(t) : Math.min(maxUsers, Math.max(includedUsers[t.tier], t.users))
}
export function occupiedSeats(users: readonly { blocked?: boolean }[]) {
  // Invitations reserve a seat until the account is removed or permanently blocked.
  return users.filter((u) => !u.blocked).length
}
export type Tariff = { tier: Tier; users: number; companies?: number }
export const defaultTariff: Tariff = { tier: 'Business', users: includedUsers.Business }
export type TierRequest = { name: Tier; requested: string; users?: number; companies?: number }

export function requestedTariff(r: TierRequest): Tariff {
  return {
    tier: r.name,
    users: r.users ?? includedUsers[r.name],
    ...(r.companies === undefined ? {} : { companies: r.companies }),
  }
}
export function validTariff({ tier, users, companies }: Tariff) {
  return (
    Object.hasOwn(rates, tier) &&
    Number.isInteger(users) &&
    users >= 1 &&
    users <= (tier === 'Solo' ? soloMaxUsers : maxUsers) &&
    (companies === undefined ||
      (Number.isInteger(companies) &&
        companies >= 1 &&
        companies <= (tier === 'Professional' ? maxCompanies : includedCompanies[tier])))
  )
}

type PriceLine = { code: string; label: string; quantity: number; unit: number }
export function priceLines(t: Tariff): PriceLine[] {
  if (!validTariff(t)) throw Error('Tarif, Benutzer und Firmenanzahl prüfen.')
  const { tier, users, companies = includedCompanies[tier] } = t
  const extraUsers = users - includedUsers[tier]
  const extraCompanies = companies - includedCompanies[tier]
  const lines: PriceLine[] = [{ code: tier, label: tier, quantity: 1, unit: rates[tier] }]
  if (extraUsers > 0)
    lines.push({
      code: tier + 'User',
      label: 'Zusatzbenutzer',
      quantity: extraUsers,
      unit: extraRates[tier],
    })
  if (extraCompanies > 0)
    lines.push({
      code: 'ProfessionalCompany',
      label: extraCompanies === 1 ? 'Zusatzfirma' : 'Zusatzfirmen',
      quantity: extraCompanies,
      unit: companyRate,
    })
  return lines
}
export function monthly(t: Tariff) {
  return priceLines(t).reduce((sum, line) => sum + line.quantity * line.unit, 0)
}
export function companyLabel(t: Tariff) {
  const count = t.companies ?? includedCompanies[t.tier]
  return ' · ' + count + (count === 1 ? ' Firma' : ' Firmen')
}
