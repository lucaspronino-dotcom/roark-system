import assert from 'node:assert/strict'
import { test } from 'node:test'
import { filterContracts } from './contractFilters.js'

const contracts = [
  { id: 'expired', folder: '2', status: 'Vencido', address: 'Calle Norte', tenant: 'Ana', owner: 'Luis' },
  { id: 'active', folder: '10', status: 'Alquiler', address: 'Calle Sur', tenant: 'Ana', owner: 'Marta' },
]

test('hides expired contracts by default and preserves order and data when showing them', () => {
  const original = structuredClone(contracts)
  assert.deepEqual(filterContracts(contracts), [contracts[1]])
  assert.deepEqual(filterContracts(contracts, { showFinalized: false }), [contracts[1]])
  assert.deepEqual(filterContracts(contracts, { showFinalized: true }), contracts)
  assert.deepEqual(contracts, original)
})

test('la búsqueda incluye coincidencias de todas las carpetas sin filtrar por estado', () => {
  for (const search of ['10', 'SUR', 'marta']) {
    assert.deepEqual(filterContracts(contracts, { showFinalized: false, search }), [contracts[1]])
  }
  assert.deepEqual(filterContracts(contracts, { search: 'ana' }), contracts)
  assert.deepEqual(filterContracts(contracts, { search: 'Luis' }), [contracts[0]])
  assert.deepEqual(filterContracts(contracts, { search: 'Luis', showFinalized: true }), [contracts[0]])
  assert.deepEqual(filterContracts([], { showFinalized: false }), [])
})

test('finalizados incluye vencidos sin fecha y excluye rescindidos', () => {
  const today = new Date(2026, 11, 17)
  const ended = { ...contracts[0], end: '16/12/2026' }
  const terminated = { folder: '5', status: 'Alquiler', end: '31/12/2027', settings: { termination: { date: '17/12/2026' } } }
  const rows = [ended, ...contracts, terminated]
  const visible = options => filterContracts(rows, { today, ...options })
  assert.deepEqual(visible(), [ended, contracts[1]])
  assert.deepEqual(visible({ showFinalized: true }), [ended, ...contracts])
  assert.deepEqual(visible({ showTerminated: true }), [ended, contracts[1], terminated])
  assert.deepEqual(visible({ showTerminated: true, search: 'rescindido' }), [terminated])
  assert.deepEqual(visible({ showFinalized: true, showTerminated: true }), rows)
})

test('la carpeta 5 tiene un contrato finalizado y otro rescindido', () => {
  const first = { folder: '5', status: 'Vencido', end: '31/8/2026' }
  const second = { folder: '5', status: 'Alquiler', end: '31/8/2028', settings: { termination: { date: '1/10/2026' } } }
  const visible = options => filterContracts([first, second], { today: new Date(2026, 11, 17), ...options })
  assert.deepEqual(visible(), [])
  assert.deepEqual(visible({ search: '5' }), [first, second])
  assert.deepEqual(visible({ showFinalized: true }), [first])
  assert.deepEqual(visible({ showTerminated: true }), [second])
})

test('buscar Biondi ignora los filtros y borrarlo recupera la selección', () => {
  const ended = { owner: 'Biondi', end: '31/8/2026' }
  const terminated = { tenant: 'Biondi', end: '31/8/2028', settings: { termination: { date: '1/10/2026' } } }
  const rows = [ended, contracts[1], terminated]
  const options = { today: new Date(2026, 11, 17), showTerminated: true }
  assert.deepEqual(filterContracts(rows, { ...options, search: '  biondi ' }), [ended, terminated])
  for (const search of ['', '   ']) {
    assert.deepEqual(filterContracts(rows, { ...options, search }), [contracts[1], terminated])
  }
})

test('los finalizados siguen visibles un mes calendario inclusive', () => {
  for (const [end, lastDay] of [
    ['16/12/2026', new Date(2027, 0, 16)],
    ['31/1/2027', new Date(2027, 1, 28)],
    ['31/1/2028', new Date(2028, 1, 29)],
  ]) {
    const rows = contracts.map(contract => ({ ...contract, end }))
    assert.deepEqual(filterContracts(rows, { today: lastDay }), rows)
    const today = new Date(lastDay)
    today.setDate(today.getDate() + 1)
    assert.deepEqual(filterContracts(rows, { today }), [])
    assert.deepEqual(filterContracts(rows, { today, showFinalized: true }), rows)
    assert.deepEqual(filterContracts(rows, { today, search: 'Ana' }), rows)
  }
})
