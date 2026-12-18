export function parseNumber(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0
  const normalizedValue = String(value ?? "")
    .replace(/\$/g, "")
    .replace(/%/g, "")
    .replace(/\./g, "")
    .replace(",", ".")
    .trim()
  const parsedValue = Number(normalizedValue)

  return Number.isFinite(parsedValue) ? parsedValue : 0
}

export function roundSettlementAmount(amount) {
  const pesos = Math.round(Math.abs(amount))
  return amount < 0 && pesos !== 0 ? -pesos : pesos
}
