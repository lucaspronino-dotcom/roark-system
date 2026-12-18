import assert from 'node:assert/strict'
import test from 'node:test'
import { tenantFields, tenantPanelChanges } from './contractPeople.js'

const tenant = { id: 'a', rentalAddress: 'Centro', person: { firstName: 'Ana', lastName: 'Test', dni: '00123' } }

test('solo se envían los cambios del titular y los formularios adicionales con datos', () => {
  const draft = {
    id: tenant.id,
    tenants: [{ ...tenantFields(tenant), phone: '00001' }, {}, { firstName: 'Juan' }],
    guarantors: [{ firstName: '  ' }, { firstName: 'Julia' }, { dni: '003' }],
  }
  assert.deepEqual(tenantPanelChanges(tenant, draft), {
    tenantDetails: { phone: '00001' },
    tenantPanel: { additional: [{ firstName: 'Juan' }], guarantors: [{ firstName: 'Julia' }, { dni: '003' }] },
  })
  assert.deepEqual(tenantPanelChanges({ ...tenant, id: 'b' }, draft), {})
})

test('vaciar los garantes no toca la persona principal', () => {
  const draft = { id: tenant.id, tenants: [tenantFields(tenant)], guarantors: [{}] }
  assert.deepEqual(tenantPanelChanges(tenant, draft), { tenantPanel: { additional: [], guarantors: [] } })
})
