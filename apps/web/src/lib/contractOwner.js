export function ownerDetails(owner, draft) {
  const original = {
    ownerDni: owner?.person.dni ?? '',
    ownerCbu: owner?.transferAliasOrCbu ?? '',
  }
  const values = owner && draft?.id === owner.id ? { ...original, ...draft.values } : original
  const changes = {}
  for (const key of Object.keys(original)) {
    if (values[key] !== original[key]) changes[key] = values[key].trim()
  }
  return { values, changes }
}
