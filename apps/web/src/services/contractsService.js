import { get, patch, post, remove } from "@/services/apiClient"

function getContracts() {
  return get("/contracts")
}

function createContract(contract) {
  return post("/contracts", contract)
}

function updateContract(id, contract) {
  return patch(`/contracts/${id}`, contract)
}

function deleteContract(id) {
  return remove(`/contracts/${id}`)
}

export { createContract, deleteContract, getContracts, updateContract }

export function getMonthlyLocks() {
  return get("/contracts/monthly-locks")
}

export function saveMonthlyServices(id, period, changes) {
  return patch(`/contracts/${id}/monthly-services`, { period, changes })
}

export function getRentIndices(type) {
  return get(`/contracts/rent-indices/${type}`)
}
