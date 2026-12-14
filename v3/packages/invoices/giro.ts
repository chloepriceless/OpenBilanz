export function giroText(name: string, iban: string, number: string, cents: number) {
  const account = iban.toUpperCase().replace(/ /g, '')
  if (!/^DE\d{20}$/.test(account) || !Number.isSafeInteger(cents) || cents < 1 || cents > 99999999999)
    return
  if (
    Number(account.slice(2, 4)) < 2 ||
    Number(account.slice(2, 4)) > 98 ||
    BigInt(account.slice(4) + '1314' + account.slice(2, 4)) % 97n !== 1n
  )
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
