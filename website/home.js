// Rechenbeispiel in Cent. Es gibt keine Verbindung zu den Arbeitsbereichen.
const [less, more] = document.querySelectorAll('.step button')
const euro = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' })
let hours = 3

function update(change) {
  hours = Math.min(24, Math.max(1, hours + change))
  less.disabled = hours === 1
  more.disabled = hours === 24
  document.getElementById('hours').textContent = hours + ' h'
  const labor = hours * 6500
  const net = 24000 + labor + 2000
  const tax = Math.round(net * 19 / 100)
  for (const [id, cents] of Object.entries({ labor, net, tax, gross: net + tax })) {
    document.getElementById(id).textContent = euro.format(cents / 100)
  }
}

less.addEventListener('click', () => update(-1))
more.addEventListener('click', () => update(1))
document.querySelector('.hint').hidden = false
update(0)
