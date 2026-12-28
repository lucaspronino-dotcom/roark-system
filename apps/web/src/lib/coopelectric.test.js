import test from 'node:test'
import assert from 'node:assert/strict'
import { invoiceInput, invoicePreview, invoicePending } from './coopelectric.js'
import { monthlySupply } from './monthlyServices.js'

test('carpeta 6, agua 1075, solo el período seleccionado y el servicio correcto', () => {
  const supply = monthlySupply({ folder: 6, settings: { supplyNumbers: { water: '1075' } } }, { category: 'water' })
  const result = { period: '2026-12', status: 'ready', invoices: [
    { category: 'electricity', supply: '1075', amount: '$ 20' },
    { category: 'water', supply: '01075', amount: '$ 10,50' },
  ] }
  assert.deepEqual(invoicePreview(result, '2026-12', 'water', supply), { amount: '$ 10,50' })
  assert.equal(invoicePreview(result, '2027-01', 'water', supply), null)
  assert.equal(invoicePreview(result, '2026-12', 'water', '1255').reason, 'Sin factura para ese período')
  assert.equal(invoicePreview({ ...result, status: 'expired' }, '2026-12', 'water', supply), null)
  result.invoices.push(result.invoices[1])
  assert.match(invoicePreview(result, '2026-12', 'water', supply).reason, /Varias/)
})

test('completa importes editables sin pisar cambios ni celdas protegidas', () => {
  const bill = { amount: '$ 1.234,50' }
  const cell = { configured: true, amount: 300 }
  assert.equal(invoiceInput(bill, {}, cell), bill.amount)
  assert.equal(invoiceInput(bill, {}, { category: 'gas' }), undefined)
  for (const draft of ['', null, '100']) assert.equal(invoiceInput(bill, {}, cell, draft), undefined)
  assert.equal(invoiceInput(bill, { locked: true }, cell), undefined)
  assert.equal(invoiceInput(bill, {}, { ...cell, updated: true }), bill.amount)
  assert.equal(invoiceInput(bill, {}, { ...cell, updated: true }, '99'), undefined)
  assert.equal(invoiceInput(bill, {}, { ...cell, updated: true, source: 'coopelectric', amount: 1235 }), undefined)
  assert.equal(invoiceInput(bill, {}, { ...cell, ambiguous: true }), undefined)
  assert.equal(invoiceInput({ amount: '---' }, {}, cell), undefined)
})

test('indica espera solo en suministros que se pueden completar', () => {
  const cell = { category: 'water', configured: true }
  const loading = (service = cell, supply = '1075', row = {}, draft, status = 'loading') =>
    invoicePending(status, supply, row, service, draft)
  assert.equal(loading(), true)
  assert.equal(loading({ category: 'water' }), false)
  assert.equal(loading({ ...cell, category: 'electricity' }), true)
  assert.equal(loading({ ...cell, category: 'gas' }), false)
  assert.equal(loading(cell, ''), false)
  assert.equal(loading(cell, '1075', { locked: true }), false)
  assert.equal(loading({ ...cell, ambiguous: true }), false)
  assert.equal(loading({ ...cell, updated: true }), true)
  assert.equal(loading(cell, '1075', {}, '123'), false)
  assert.equal(loading(cell, '1075', {}, undefined, 'expired'), true)
  for (const status of ['ready', 'closed', 'error', 'install']) {
    assert.equal(loading(cell, '1075', {}, undefined, status), false)
  }
})

test('omite casilleros oscuros de Agua y Luz incluso con factura del suministro', () => {
  for (const category of ['water', 'electricity']) {
    const invoice = { category, supply: '01075', amount: '$ 2.345,00' }
    const result = { status: 'ready', period: '2026-12', invoices: [invoice] }
    const input = (row = {}, draft, supply = '1075') =>
      invoiceInput(invoicePreview(result, result.period, category, supply), row, { category }, draft)
    assert.equal(input(), undefined)
    assert.equal(input({ locked: true }), undefined)
    assert.equal(input({}, '90'), undefined)
    assert.equal(input({}, undefined, ''), undefined)
    result.invoices.push(invoice)
    assert.equal(input(), undefined)
  }
})

test('carpeta 7: importa Luz aunque el valor anterior coincida, sin duplicar el mes guardado', () => {
  const row = { folder: '7', supplyNumbers: { electricity: '92575' }, settings: { supplyPercentages: { electricity: 33 } } }
  const cell = { category: 'electricity', configured: true, updated: false, amount: 296301 }
  const invoice = { category: 'electricity', supply: '092575', amount: '$ 296.301,00' }
  const result = { status: 'ready', period: '2026-12', invoices: [invoice] }
  const preview = invoicePreview(result, result.period, cell.category, monthlySupply(row, cell))
  assert.equal(invoiceInput(preview, row, cell), invoice.amount)
  assert.equal(invoiceInput(preview, row, { ...cell, updated: true, source: 'coopelectric' }), undefined)
  assert.equal(invoiceInput({ amount: '$ 328.556,00' }, row, cell), '$ 328.556,00')
})

test('al guardar una coincidencia sin origen persiste el tic solo una vez', () => {
  const preview = { amount: '$ 2.345,00' }
  const cell = { configured: true, category: 'water', updated: true, amount: 2345 }
  assert.equal(invoiceInput(preview, {}, cell), preview.amount)
  assert.equal(invoiceInput(preview, {}, { ...cell, source: 'coopelectric' }), undefined)
  assert.equal(invoiceInput(preview, { locked: true }, cell), undefined)
  assert.equal(invoiceInput(preview, {}, cell, '2345'), undefined)
})
