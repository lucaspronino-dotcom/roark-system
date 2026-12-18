import assert from 'node:assert/strict'
import { test } from 'node:test'
import { contractPeriodRows, getPeriodRows } from './contractPeriods.js'

test('carpeta 0: 24 cuotas con ajuste anual descartan cortes sobrantes', () => {
  const rows = [12, 16, 20, 24].map(untilInstallment => ({
    untilInstallment, rent: untilInstallment === 12 ? '350.000,00' : '',
  }))
  const result = contractPeriodRows({ installments: '24', adjustmentInterval: '12', rows })
  assert.deepEqual(result, [rows[0], { untilInstallment: 24, rent: '' }])
  assert.equal(rows[1].untilInstallment, 16)
})

test('conserva el importe de la primera cuota de cada período', () => {
  const rows = [6, 12, 18, 24].map(untilInstallment => ({ untilInstallment, rent: String(untilInstallment) }))
  const result = contractPeriodRows({ installments: 24, adjustmentInterval: 12, rows })
  assert.deepEqual(result.map(row => row.rent), ['6', '18'])
})

test('incluye el último tramo parcial y admite contratos sin ajuste', () => {
  assert.deepEqual(getPeriodRows(25, 12), [12, 24, 25])
  assert.deepEqual(getPeriodRows(24, 0), [24])
  assert.deepEqual(getPeriodRows(0, 12), [])
})
