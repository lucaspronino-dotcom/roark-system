import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSettlementPdf } from './settlementPdf.js'
import { createRegularConceptItem, mergeConceptDraft } from './regularConcepts.js'
import { getMonthlyCells, isContractInMonth, isMonthlyContractVisible, monthlyCellTitle, monthlyConcepts, monthlyDate, nextMonthlyCell, parseServiceAmount, parseSupplyPercentage, planMonthlyPaste, serviceCategory } from './monthlyServices.js'

const urban = {
  id: 'urban-1', detail: 'Proporcional de servicios urbanos', numericAmount: 1250.5,
  tenantEffect: 'addToPayment', ownerEffect: 'discountOwner', startDate: '5/10/2026',
}
const settings = {
  regularConcepts: [urban],
  monthlyServices: {
    '2026-11': { urban: { conceptId: urban.id, amount: 0 } },
    '2027-01': { urban: { conceptId: urban.id, amount: 2000 } },
  },
}
const urbanCell = (settings, month) => getMonthlyCells({ settings }, monthlyDate(month)).find(cell => cell.category === 'urban')

test('supply percentage accepts decimal commas and rejects invalid input', () => {
  assert.equal(parseSupplyPercentage('37,25'), 37.25)
  assert.equal(parseSupplyPercentage('100.00'), 100)
  for (const value of ['', ' ', '-1', '100,01', '1.234', 'abc']) {
    assert.ok(Number.isNaN(parseSupplyPercentage(value)))
  }
})

test('supply percentages keep the full bill editable and round the share once', () => {
  const water = { ...urban, detail: 'Agua', numericAmount: 10.01 }
  const config = {
    supplyPercentages: { water: 50, gas: 12.5 },
    monthlyServices: { '2026-11': { gas: { single: true, conceptId: 'g', detail: 'Gas', amount: 80 } } },
  }
  const date = monthlyDate('2026-11')
  const items = () => monthlyConcepts(config, [water], date).map(c => createRegularConceptItem(c, date))
  assert.deepEqual(items().map(i => [i.monthlyAmount, i.edit, i.ownerAmount]), [[10, 5, -5], [80, 10, 0]])
  config.supplyPercentages.water = 0
  assert.equal(items()[0].edit, 0)
  delete config.supplyPercentages
  assert.equal(items()[0].edit, 10)
})

test('the account and spreadsheet share period overrides, carry forward zero and disregard future changes', () => {
  for (const [month, amount, updated] of [
    ['2026-10', 1251, false], ['2026-11', 0, true], ['2026-12', 0, false], ['2027-01', 2000, true],
  ]) {
    const date = monthlyDate(month)
    const cell = urbanCell(settings, month)
    const concept = monthlyConcepts(settings, [urban], date)[0]
    const item = createRegularConceptItem(concept, date)
    assert.equal(cell.amount, amount)
    assert.equal(cell.updated, updated)
    assert.equal(item.edit, amount)
    assert.equal(item.conceptId, urban.id)
    assert.equal(Math.abs(item.ownerAmount), amount)
    assert.match(item.description, /Proporcional de servicios urbanos/)
    assert.equal(mergeConceptDraft(item, { ...item, edit: 999 }).edit, amount)
  }
})

test('recognizes unambiguous imported names and leaves combined services and schedule conflicts for review', () => {
  assert.equal(serviceCategory({ detail: 'Proporcional 50% luz' }), 'electricity')
  assert.equal(serviceCategory({ detail: 'Agua proporcional 50%' }), 'water')
  assert.equal(serviceCategory({ detail: 'expensas (parquero)' }), 'expenses')
  assert.equal(serviceCategory({ detail: 'EXPENSAS y AGUA' }), null)
  assert.equal(serviceCategory({ detail: 'honorarios' }), null)
  assert.equal(serviceCategory({ detail: 'agua', serviceCategory: null }), null)
  assert.equal(urbanCell({ regularConcepts: [{ ...urban, selectedMonths: [1] }] }, '2026-11').configured, undefined)
  assert.equal(urbanCell({ regularConcepts: [urban, { ...urban, id: 'duplicate' }] }, '2026-11').ambiguous, true)
})

test('one-time expenses retain their description and apply to a single period', () => {
  const settings = { monthlyServices: { '2026-11': { miscellaneous: { conceptId: 'extra', amount: 52.5, single: true, detail: 'Reparación' } } } }
  const date = monthlyDate('2026-11')
  assert.match(createRegularConceptItem(monthlyConcepts(settings, [], date)[0], date).description, /Reparación/)
  assert.deepEqual(monthlyConcepts(settings, [], monthlyDate('2026-12')), [])
})

test('calendar eligibility includes partial months regardless of current contract status', () => {
  const contract = { startDate: '20/10/2026', end: '4/12/2026', status: 'Vencido' }
  assert.equal(isContractInMonth(contract, monthlyDate('2026-10')), true)
  assert.equal(isContractInMonth(contract, monthlyDate('2026-12')), true)
  assert.equal(isContractInMonth(contract, monthlyDate('2027-01')), false)
})

test('monthly visibility hides ended and terminated contracts by default', () => {
  const active = { startDate: '20/10/2026', end: '31/12/2026', status: 'Alquiler' }
  const expired = { ...active, status: 'Vencido' }
  const ended = { ...active, end: '30/11/2026' }
  const terminated = { ...active, settings: { termination: { date: '10/11/2026' } } }
  const importedTermination = { ...active, settings: { termination: { date: '2026-11-10' } } }
  const today = new Date(2026, 11, 10)
  const november = monthlyDate('2026-11')
  assert.equal(isMonthlyContractVisible(active, november, { today }), true)
  for (const contract of [expired, ended, terminated, importedTermination]) {
    assert.equal(isMonthlyContractVisible(contract, november, { today }), false)
    assert.equal(isMonthlyContractVisible(contract, november, { today, showExpired: true }), true)
  }
  assert.equal(isMonthlyContractVisible(terminated, monthlyDate('2026-12'), { today, showExpired: true }), false)
  assert.equal(isMonthlyContractVisible(active, monthlyDate('2027-01'), { today, showExpired: true }), false)
  assert.equal(isMonthlyContractVisible({ ...active, end: '10/12/2026' }, november, { today }), true)
})

test('keyboard navigation skips empty or locked cells and Enter opens the first service in the next eligible row', () => {
  const yes = { configured: true }
  const rows = [{ cells: [{}, yes, yes] }, { cells: [{}, {}] }, { locked: true, cells: [yes] }, { cells: [yes, yes] }]
  assert.deepEqual(nextMonthlyCell(rows, 0, 1, 'Tab'), { row: 0, column: 2 })
  assert.deepEqual(nextMonthlyCell(rows, 0, 2, 'Enter'), { row: 3, column: 0 })
  assert.deepEqual(nextMonthlyCell(rows, 3, 0, 'Tab', true), { row: 0, column: 2 })
})

test('rectangular paste preserves contract identity for repeated folders and rejects invalid blocks', () => {
  const cells = [{ category: 'electricity', configured: true }, { category: 'water', configured: true }]
  const rows = [{ id: 'a', folder: '12', cells }, { id: 'b', folder: '12', cells }]
  assert.deepEqual(planMonthlyPaste('0\t1.200,25\r\n45,10\t\r\n', rows, 0, 0).map(({ id, cell, amount }) => [id, cell.category, amount]), [
    ['a', 'electricity', 0], ['a', 'water', 1200], ['b', 'electricity', 45],
  ])
  assert.throws(() => planMonthlyPaste('20\n21', rows, 0, 0, true))
  assert.throws(() => planMonthlyPaste('20\tmonto', rows, 0, 0))
  assert.throws(() => planMonthlyPaste('20\t21', rows, 0, 1))
  assert.throws(() => planMonthlyPaste('20', [{ ...rows[0], locked: true }], 0, 0))
  assert.equal(parseServiceAmount('$ 0,00'), 0)
  assert.equal(parseServiceAmount('12.50'), 13)
  assert.ok(Number.isNaN(parseServiceAmount('')))
  assert.ok(Number.isNaN(parseServiceAmount('1,234')))
})

test('el PDF de liquidación muestra el servicio en pesos enteros', async () => {
  const period = monthlyDate('2027-01')
  const serviceSettings = {
    monthlyServices: { '2027-01': { urban: { conceptId: urban.id, amount: 250.35 } } },
  }
  const item = createRegularConceptItem(monthlyConcepts(serviceSettings, [urban], period)[0], period)
  const pdf = createSettlementPdf({
    contract: { folder: '1', tenant: 'Inquilino', address: 'Domicilio' }, documentTitle: 'Liquidación',
    date: '1/1/2027', notes: [], items: [{ ...item, penaltyAmount: 0, totalAmount: item.edit }],
    total: item.edit, paidAmount: item.edit, balance: 0,
  })
  assert.equal(item.edit, 250)
  assert.match(await pdf.text(), /250\)/)
  assert.doesNotMatch(await pdf.text(), /250,35/)
})

test('cada casilla muestra el suministro de su contrato y conserva los avisos', () => {
  const contract = { settings: { supplyNumbers: { electricity: '0012', gas: '42', water: '35' } } }
  assert.equal(monthlyCellTitle(contract, { category: 'electricity' }), 'Suministro de luz: 0012')
  assert.equal(monthlyCellTitle(contract, { category: 'water' }), 'Suministro de agua: 35')
  assert.match(monthlyCellTitle(contract, { category: 'gas', ambiguous: true }), /^Suministro de gas: 42\nRevisá/)
  assert.equal(monthlyCellTitle(contract, { category: 'internet' }), undefined)
  assert.equal(monthlyCellTitle({}, { category: 'gas' }), undefined)
})

test('la planilla usa el suministro de la propiedad aunque el contrato conserve otro anterior', () => {
  const contract = { settings: { supplyNumbers: { gas: '42' } }, supplyNumbers: { gas: '0007' } }
  assert.equal(monthlyCellTitle(contract, { category: 'gas' }), 'Suministro de gas: 0007')
  contract.supplyNumbers = {}
  assert.equal(monthlyCellTitle(contract, { category: 'gas' }), undefined)
})

test('el tic de Coopelectric pertenece al concepto y mes guardados, sin heredarse', () => {
  const water = { ...urban, detail: 'Agua', id: 'water' }
  const entry = { conceptId: water.id, amount: 100, source: 'coopelectric' }
  const contract = { settings: { regularConcepts: [water], monthlyServices: { '2026-11': { water: entry } } } }
  const cell = month => getMonthlyCells(contract, monthlyDate(month)).find(item => item.category === 'water')
  assert.equal(cell('2026-11').source, 'coopelectric')
  assert.equal(cell('2026-12').source, undefined)
  entry.conceptId = 'otro'
  assert.equal(cell('2026-11').source, undefined)
  entry.single = true
  contract.settings.regularConcepts = []
  assert.equal(cell('2026-11').source, 'coopelectric')
})
