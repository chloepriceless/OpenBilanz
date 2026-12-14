export function accountNumber(value: string) {
  const iban = value.replace(/ /g, '').toUpperCase()
  if (
    !/^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/.test(iban) ||
    (iban.startsWith('DE') && !/^DE\d{20}$/.test(iban))
  )
    return
  const check = Number(iban.slice(2, 4))
  if (check < 2 || check > 98) return
  const digits = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, (c) =>
    String(c.charCodeAt(0) - 55)
  )
  return BigInt(digits) % 97n === 1n ? iban : undefined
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
