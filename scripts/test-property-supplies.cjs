// docker compose -f docker-compose.dev.yml exec -T api node scripts/test-property-supplies.cjs
const assert = require('node:assert/strict')
const { PrismaClient } = require('node:module').createRequire(require.resolve('../apps/api/package.json'))('@prisma/client')
const { ContractsService } = require('../apps/api/.cache/dist/src/contracts/contracts.service.js')
const db = new PrismaClient()
const rollback = new Error('rollback')
async function run() {
  await db.$transaction(async tx => {
    const [database] = await tx.$queryRaw`SELECT current_database() AS name`
    assert.equal(database.name, 'db_roark_dev')
    const service = new ContractsService({ contract: tx.contract, $transaction: fn => fn(tx) })
    const [a, b] = await tx.tenant.findMany({ take: 2, select: { id: true } })
    const owner = await tx.owner.findFirstOrThrow({ select: { id: true } })
    const create = async () => {
      const property = await tx.property.create({ data: {
        folder: 'test', address: 'Test', type: 'Test', status: 'Test', city: 'Test',
      } })
      return service.create({
        folder: 'test', startDate: '1/1/2026', endDate: '31/12/2026', status: 'ACTIVE',
        ownerId: owner.id, tenantId: a.id, propertyId: property.id, supplyNumbers: { water: '00123' },
      })
    }
    const first = await create()
    const second = await create()
    assert.equal(second.supplyNumbers.water, '00123')
    const changed = await service.update(first.id, { tenantId: b.id, supplyNumbers: { gas: '007' } })
    assert.deepEqual(changed.supplyNumbers, { water: '00123', gas: '007' })
    const next = await service.create({
      folder: 'test', startDate: '1/1/2027', endDate: '31/12/2027', status: 'ACTIVE',
      ownerId: owner.id, tenantId: a.id, propertyId: first.propertyId,
    })
    assert.deepEqual(next.supplyNumbers, changed.supplyNumbers)
    const settings = {
      regularConcepts: [{ id: 'regular:water', detail: 'Agua', serviceCategory: 'water' }],
      supplyPercentages: { water: 37.5 },
      legacyConceptsVersion: 1,
    }
    await service.update(next.id, { supplyNumbers: { water: '456' }, settings })
    const reopened = await service.findOne(next.id)
    assert.equal(reopened.settings.supplyPercentages.water, 37.5)
    assert.equal(reopened.settings.regularConcepts[0].detail, 'Agua')
    assert.equal(reopened.supplyNumbers.water, '456')
    assert.equal((await service.findOne(first.id)).settings?.supplyPercentages, undefined)
    assert.equal((await service.findOne(first.id)).supplyNumbers.water, '456')
    assert.equal((await service.findOne(second.id)).supplyNumbers.water, '00123')
    const period = '2027-01'
    const water = { category: 'water', conceptId: 'regular:water', amount: 2345 }
    await service.updateMonthlyServices(next.id, { period, changes: [water] })
    await service.updateMonthlyServices(next.id, { period, changes: [{ ...water, source: 'coopelectric' }] })
    const listed = (await service.findAll()).find(contract => contract.id === next.id)
    assert.equal(listed.settings.monthlyServices[period].water.source, 'coopelectric')
    assert.equal(listed.settings.monthlyServices[period].water.amount, water.amount)
    throw rollback
  }).catch(error => { if (error !== rollback) throw error })
  console.log('OK: suministros compartidos por propiedad, cambios de prueba revertidos')
}
run().finally(() => db.$disconnect())
