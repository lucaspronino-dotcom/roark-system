export const personFields = {
  firstName: "name", lastName: "lastName", dni: "dni",
  rentalAddress: "address", phone: "phone", email: "email",
}

export function tenantFields(tenant) {
  const person = { ...tenant?.person, rentalAddress: tenant?.rentalAddress }
  return Object.fromEntries(Object.keys(personFields).map(key => [key, person[key] ?? ""]))
}

export function tenantPanelChanges(tenant, draft) {
  if (!draft || draft.id !== tenant?.id) return {}
  const [primary, ...additional] = draft.tenants
  const original = tenantFields(tenant)
  const changes = Object.entries(primary).filter(([key, value]) => value !== original[key])
  const filled = person => Object.values(person).some(value => value.trim())
  return {
    ...(changes.length ? { tenantDetails: Object.fromEntries(changes) } : {}),
    tenantPanel: { additional: additional.filter(filled), guarantors: draft.guarantors.filter(filled) },
  }
}
