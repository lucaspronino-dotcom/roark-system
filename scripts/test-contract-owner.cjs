const assert = require('node:assert/strict')
const { test } = require('node:test')
const { ContractsService } = require('../apps/api/dist/src/contracts/contracts.service.js')

test('dos carpetas del mismo titular actualizan el registro compartido y preservan los campos omitidos', async () => {
  const updates = []
  const person = { firstName: 'Test', lastName: 'Titular' }
  const record = {
    ownerId: 'shared', owner: { id: 'shared', person }, tenant: { person },
    property: {}, startDate: new Date(), endDate: new Date(),
  }
  const tx = {
    $queryRaw: async () => [],
    owner: { update: async input => updates.push(input) },
    contract: {
      findUnique: async () => record,
      findUniqueOrThrow: async () => record,
      update: async () => record,
    },
  }
  const service = new ContractsService({ contract: tx.contract, $transaction: fn => fn(tx) })
  await service.update('a', { ownerDni: ' 00123 ', ownerCbu: '00042' })
  await service.update('b', { ownerCbu: '' })
  await service.update('b', { folder: '10' })
  assert.deepEqual(updates, [
    { where: { id: 'shared' }, data: { person: { update: { dni: '00123' } }, transferAliasOrCbu: '00042' } },
    { where: { id: 'shared' }, data: { transferAliasOrCbu: null } },
  ])
})
