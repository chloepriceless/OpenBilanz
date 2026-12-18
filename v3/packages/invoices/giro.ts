import { isValidIBAN } from 'ibantools'

export function accountNumber(value: string) {
  const compact = value.replace(/ /g, '')
  if (!/^[a-zA-Z]{2}\d{2}[a-zA-Z0-9]{11,30}$/.test(compact)) return
  const iban = compact.toUpperCase()
  // A correct checksum alone does not establish a valid national format.
  if (!isValidIBAN(iban) || /^DE\d{10}0{10}$/.test(iban)) return
  return iban
}
export function giroText(name: string, iban: string, number: string, cents: number) {
  const account = accountNumber(iban) ?? ''
  if (!/^DE\d{20}$/.test(account) || !Number.isSafeInteger(cents) || cents < 1 || cents > 99999999999)
    return
  if (
    !name.trim() ||
    [...name].length > 70 ||
    !number.trim() ||
    number.length > 140 ||
    /[\u0000-\u001f\u007f]/.test(name + number)
  )
    return
  const text = [
    'BCD',
    '002',
    '1',
    'SCT',
    '',
    name,
    account,
    'EUR' + (cents / 100).toFixed(2),
    '',
    '',
    number,
  ].join('\n')
  if (new TextEncoder().encode(text).length <= 331) return text
}
