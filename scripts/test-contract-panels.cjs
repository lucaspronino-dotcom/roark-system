// docker compose -f docker-compose.dev.yml exec -T api node scripts/test-contract-panels.cjs
const assert = require('node:assert/strict')
const api = require('node:module').createRequire(require.resolve('../apps/api/package.json'))
const { PrismaClient } = api('@prisma/client')
const { PropertiesService } = api('./.cache/dist/src/properties/properties.service.js')
const { ContractsService } = api('./.cache/dist/src/contracts/contracts.service.js')
const { UpdateContractDto } = api('./.cache/dist/src/contracts/dto/update-contract.dto.js')
const { ValidationPipe } = api('@nestjs/common')
const db = new PrismaClient()
const rollback = new Error('rollback')
async function run() {
  await db.$transaction(async tx => {
    const [database] = await tx.$queryRaw`SELECT current_database() AS name`
    assert.equal(database.name, 'db_roark_dev')
    const service = new ContractsService({ contract: tx.contract, $transaction: fn => fn(tx) })
    const person = { firstName: 'Test', lastName: 'Persona', phone: '', email: '' }
    const tenant = await tx.tenant.create({ data: { rentalAddress: '', person: { create: person } } })
    const owner = await tx.owner.create({ data: { address: '', city: '', person: { create: person } } })
    const properties = new PropertiesService(tx)
    const property = await properties.create({
      folder: 'test', address: 'Test', type: 'Test', status: 'Test', city: 'Test',
      owners: [{ ownerId: owner.id }], propertyTaxNumber: ' 001-002 ',
    })
    assert.equal(property.propertyTaxNumber, '001-002')
    const record = await service.create({
      folder: 'test', startDate: '1/1/2026', endDate: '31/12/2026', status: 'ACTIVE',
      ownerId: owner.id, tenantId: tenant.id, propertyId: property.id,
      settings: { periods: { installments: '12' } },
    })
    const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true })
    const patch = async body => service.update(record.id, await pipe.transform(body, { type: 'body', metatype: UpdateContractDto }))
    assert.equal(record.propertyTaxNumber, '001-002')
    await patch({ propertyTaxNumber: '000-123' })
    assert.equal((await properties.findOne(property.id)).propertyTaxNumber, '000-123')
    await patch({ ownerCbu: '000123', ownerPanel: { description: 'Prueba' }, propertyAddress: 'Nueva' })
    await patch({ tenantDetails: { firstName: 'Ana', phone: '123' }, tenantPanel: { guarantors: [{ firstName: 'Julia' }] } })
    await patch({ settings: record.settings })
    const reopened = await service.findOne(record.id)
    assert.equal(reopened.settings.tenantPanel.guarantors[0].firstName, 'Julia')
    assert.equal(reopened.settings.ownerPanel.description, 'Prueba')
    assert.equal(reopened.settings.periods.installments, '12')
    assert.equal(reopened.tenant, 'persona, ana')
    assert.equal(reopened.address, 'Nueva')
    assert.equal(reopened.propertyTaxNumber, '000-123')
    await patch({ propertyTaxNumber: '' })
    assert.equal((await service.findOne(record.id)).propertyTaxNumber, '')
    assert.equal((await tx.owner.findUniqueOrThrow({ where: { id: owner.id } })).transferAliasOrCbu, '000123')
    await assert.rejects(patch({ tenantDetails: { email: 'invalid' } }))
    throw rollback
  }).catch(error => { if (error !== rollback) throw error })
  console.log('OK: guardado independiente y reapertura. Transacción revertida.')
}
run().finally(() => db.$disconnect())
