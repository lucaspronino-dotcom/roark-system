import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ownerDetails } from './contractOwner.js'

const owner = { id: 'a', person: { dni: '00123' }, transferAliasOrCbu: '00042' }

test('el documento y la cuenta se leen del propietario y solo se envían los cambios', () => {
  assert.deepEqual(ownerDetails(owner).values, { ownerDni: '00123', ownerCbu: '00042' })
  assert.deepEqual(ownerDetails(owner, { id: 'a', values: { ownerDni: ' 00456 ' } }).changes, { ownerDni: '00456' })
  assert.deepEqual(ownerDetails(owner, { id: 'a', values: { ownerCbu: '' } }).changes, { ownerCbu: '' })
})

test('al cambiar de propietario no se transfieren ediciones pendientes', () => {
  const draft = { id: 'b', values: { ownerDni: '789', ownerCbu: '012' } }
  assert.deepEqual(ownerDetails(owner, draft), ownerDetails(owner))
  assert.deepEqual(ownerDetails(null, draft).changes, {})
})
