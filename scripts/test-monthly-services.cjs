// Run after npm run build:api.
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { applyMonthlyChanges, readMonthlyChanges } = require('../apps/api/dist/src/contracts/monthly-services.js')
const { ContractsService } = require('../apps/api/dist/src/contracts/contracts.service.js')

const id = '3a87844b-787c-42b3-a05e-7c875c79762a'
const water = { category: 'water', conceptId: 'water-1', amount: 0 }
const base = {
  operatorsNote: 'Revisar',
  regularConcepts: [{ id: 'water-1', detail: 'Agua', serviceCategory: 'water' }],
  monthlyServices: { '2026-10': { water: { conceptId: 'water-1', amount: 1500 } } },
}

test('updates are idempotent, restore the inherited amount and isolate periods and settings', () => {
  const saved = applyMonthlyChanges(base, '2026-11', [water])
  assert.deepEqual(saved.monthlyServices['2026-11'].water, { conceptId: 'water-1', amount: 0 })
  assert.deepEqual(saved.monthlyServices['2026-10'], base.monthlyServices['2026-10'])
  assert.equal(saved.operatorsNote, base.operatorsNote)
  assert.deepEqual(applyMonthlyChanges(saved, '2026-11', [water]), saved)
  const restored = applyMonthlyChanges(saved, '2026-11', [{ ...water, amount: null }])
  assert.deepEqual(restored.monthlyServices, base.monthlyServices)
  assert.equal(restored.monthlyServicesRevision, 2)
})

test('adds one-time expenses and new regular services without duplicates', () => {
  const changes = [
    { category: 'miscellaneous', mode: 'single', detail: 'Reparación', amount: 451.25 },
    { category: 'gas', mode: 'regular', amount: 800 },
  ]
  const saved = applyMonthlyChanges(base, '2026-11', changes)
  assert.equal(saved.monthlyServices['2026-11'].miscellaneous.detail, 'Reparación')
  assert.equal(saved.monthlyServices['2026-11'].miscellaneous.single, true)
  assert.equal(saved.regularConcepts[1].startDate, '1/11/2026')
  assert.equal(saved.regularConcepts[1].id, saved.monthlyServices['2026-11'].gas.conceptId)
  assert.deepEqual(applyMonthlyChanges(saved, '2026-11', changes), saved)
})

test('validates precision and rejects duplicate categories and unknown concepts', () => {
  assert.equal(readMonthlyChanges({ period: '2026-11', changes: [water] }).changes[0].amount, 0)
  assert.throws(() => readMonthlyChanges({ period: '2026-11', changes: [water, water] }))
  assert.throws(() => readMonthlyChanges({ period: '2026-11', changes: [{ ...water, amount: 0.123 }] }))
  assert.throws(() => readMonthlyChanges({ period: '2026-13', changes: [water] }))
  assert.throws(() => applyMonthlyChanges(base, '2026-11', [{ ...water, conceptId: 'missing' }]))
})

test('a receipt covering the requested month blocks updates without touching any settings', async () => {
  let writes = 0
  const tx = {
    $queryRaw: async () => [],
    contract: {
      findUnique: async () => ({
        startDate: new Date('2026-10-01'), endDate: new Date('2027-12-31'), settings: base,
      }),
      update: async () => { writes++ },
    },
    receipt: {
      findMany: async () => [{
        origin: 'NATIVE', date: new Date('2026-12-15'), snapshot: { items: [{ dueDate: '15/11/2026' }] },
      }],
    },
  }
  const service = new ContractsService({ $transaction: async work => work(tx) })
  await assert.rejects(service.updateMonthlyServices(id, { period: '2026-11', changes: [water] }), /liquidación emitida/)
  assert.equal(writes, 0)
})

test('issued periods expose the tenant snapshot amount for display', async () => {
  const service = new ContractsService({ receipt: { findMany: async () => [{
    contractId: id, kind: 'TENANT_SETTLEMENT', origin: 'NATIVE', date: new Date('2026-12-15'),
    snapshot: { items: [{ dueDate: '1/11/2026', amount: 85.25, conceptId: 'water-1' }] },
  }] } })
  assert.deepEqual(await service.monthlyLocks(), { [id]: { '2026-11': { 'water-1': 85.25 } } })
})

test('conserva el origen de Coopelectric hasta cambiar el importe manualmente', () => {
  const period = '2026-11'
  const change = { ...water, source: 'coopelectric' }
  const saved = applyMonthlyChanges(base, period, readMonthlyChanges({ period, changes: [change] }).changes)
  assert.equal(saved.monthlyServices[period].water.source, 'coopelectric')
  assert.deepEqual(applyMonthlyChanges(saved, period, [change]), saved)
  const manual = applyMonthlyChanges(saved, period, [{ ...water, amount: 50 }])
  assert.equal(manual.monthlyServices[period].water.source, undefined)
  assert.throws(() => readMonthlyChanges({ period, changes: [{ ...change, category: 'gas' }] }))
})
