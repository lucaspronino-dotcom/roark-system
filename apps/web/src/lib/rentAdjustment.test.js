import assert from 'node:assert/strict'
import { test } from 'node:test'
import { adjustedRents } from './rentAdjustment.js'

const rows = [{ rent: '$ 100.000' }, { extras: '$ 30' }]
const indices = { '2025-01-01': 21.54, '2025-04-01': 23.42, '2025-07-01': 25 }
const calculate = (values, series = indices) =>
  adjustedRents(values, [3, 6, 7], '1/1/2025', 'ICL', series)

test('ICL diario usa los límites reales, conserva extras y admite un último tramo corto', () => {
  const result = calculate(rows)
  assert.equal(result[1].rent, '$ 108.728')
  assert.equal(result[1].extras, '$ 30')
  assert.equal(result[2].adjustment.to, '2025-07-01')
  assert.deepEqual(calculate(result, null), result)
  assert.equal(calculate(rows, {})[1].rent, '')
})

test('una corrección manual prevalece al reabrir y fija la nueva base', () => {
  const values = calculate(rows)
  values[1] = { rent: '$ 117.100' }
  const result = calculate(values)
  assert.equal(result[1].rent, '$ 117.100')
  assert.equal(result[2].rent, '$ 125.000')
  assert.deepEqual(calculate(result), result)
  assert.equal(calculate([{ rent: '$ 50.000' }, ...calculate(rows).slice(1)], {})[1].rent, '')
})

test('IPC nacional usa dos meses de desfase y no proyecta índices faltantes', () => {
  const result = adjustedRents(rows, [3, 6, 9], '31/1/2025', 'IPC', {
    '2024-11': 100, '2025-02': 112.5,
  })
  assert.equal(result[1].rent, '$ 112.500')
  assert.equal(result[2].rent, '')
  assert.equal(adjustedRents(rows, [3, 6], '1/1/2025', 'OTRO', indices), rows)
})

test('cada índice nuevo usa la última corrección manual guardada', () => {
  const calculatePeriods = (values, series) =>
    adjustedRents(values, [3, 6, 9, 12, 15], '1/1/2025', 'IPC', series)
  const published = { '2024-11': 90, '2025-02': 100, '2025-05': 110, '2025-08': 120 }
  const saved = calculatePeriods([
    { rent: '$ 100.000' }, { rent: '$ 150.000', manual: true },
    {}, { rent: '$ 180.000', manual: true },
  ], published)
  assert.equal(saved[2].rent, '$ 165.000')
  assert.equal(saved[4].rent, '')
  const reopened = calculatePeriods(JSON.parse(JSON.stringify(saved)), { ...published, '2025-11': 132 })
  assert.equal(reopened[1].manual, true)
  assert.equal(reopened[3].manual, true)
  assert.equal(reopened[4].rent, '$ 198.000')
  assert.equal(reopened[4].adjustment.base, 180000)
  assert.ok(!reopened[4].manual)
})

test('ICL publicado por adelantado espera al día de inicio del tramo', () => {
  const at = today => adjustedRents(rows, [3, 6, 9], '1/1/2025', 'ICL', indices, today)
  assert.equal(at('2025-03-31')[1].rent, '')
  assert.equal(at('2025-04-01')[1].rent, '$ 108.728')
  assert.equal(at('2025-04-01')[2].rent, '')
})

test('IPC respeta el día del contrato y el último día de un mes corto', () => {
  const at = today => adjustedRents(rows, [3, 6], '31/1/2025', 'IPC',
    { '2024-11': 100, '2025-02': 120 }, today)
  assert.equal(at('2025-04-29')[1].rent, '')
  assert.equal(at('2025-04-30')[1].rent, '$ 120.000')
})
