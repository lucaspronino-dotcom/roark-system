import { contractEndStatus, parseContractDate } from "./contractDates.js"

const collator = new Intl.Collator("es-AR", { numeric: true, sensitivity: "base" })

export const contractSortColumns = [
  { field: "folder", label: "table.columns.folder" },
  { field: "endDate", label: "table.columns.end" },
  { field: "address", label: "table.columns.address" },
  { field: "status", label: "table.columns.status" },
  { field: "tenant", label: "table.columns.collections" },
  { field: "owner", label: "table.columns.settlement" },
]

export function nextContractSort(current, field) {
  return { field, direction: current?.field === field && current.direction === "asc" ? "desc" : "asc" }
}

function valueFor(row, field) {
  if (field === "endDate" || field === "status") return parseContractDate(row.end)?.getTime() ?? null
  const value = String(row[field] ?? "").trim()
  const normalized = field === "folder" ? value.replace(/^#/, "").trim() : value
  return normalized || null
}

function statusRank(contract, today, direction) {
  const result = contractEndStatus(contract.end, today, contract.settings?.termination?.date)
  if (result === "terminated") return direction === "asc" ? -1 : 4
  if (result === "finalized") return direction === "asc" ? 0 : 3
  return contract.status === "Vencido" ? 2 : 1
}

// In server mode, keep the API's order. The same { field, direction } state
// can later be translated to validated API query parameters at the service layer.
export function sortContracts(rows, sort, mode = "client") {
  if (mode === "server" || !sort || !contractSortColumns.some(column => column.field === sort.field)) return rows
  if (!["asc", "desc"].includes(sort.direction)) return rows
  const direction = sort.direction === "asc" ? 1 : -1
  const today = new Date()
  return [...rows].sort((a, b) => {
    if (sort.field === "status") {
      const rank = statusRank(a, today, sort.direction) - statusRank(b, today, sort.direction)
      if (rank) return rank
    }
    const left = valueFor(a, sort.field)
    const right = valueFor(b, sort.field)
    // Missing/invalid values always go last, in both directions.
    if (left === null) return right === null ? 0 : 1
    if (right === null) return -1
    const comparison = typeof left === "number" ? left - right : collator.compare(left, right)
    return comparison * direction
  })
}
