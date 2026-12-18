import { contractEndStatus, isRecentlyFinalized } from "./contractDates.js"

export const DEFAULT_SHOW_EXPIRED = false
export const DEFAULT_SHOW_FINALIZED = false
export const DEFAULT_SHOW_TERMINATED = false

export function filterContracts(contracts, {
  search = "", showFinalized = DEFAULT_SHOW_FINALIZED,
  showTerminated = DEFAULT_SHOW_TERMINATED, today = new Date(),
} = {}) {
  const query = search.trim().toLowerCase()
  return contracts.filter(contract => {
    const result = contractEndStatus(contract.end, today, contract.settings?.termination?.date)
    if (!query) {
      if (result === "terminated") return showTerminated
      if (result === "finalized") return showFinalized || isRecentlyFinalized(contract.end, today)
      if (contract.status === "Vencido") return showFinalized
      return true
    }

    const label = result === "terminated" ? "Rescindido" : result === "finalized" ? "Finalizado" : contract.status
    return [contract.folder, contract.end, contract.address, label, contract.tenant, contract.owner]
      .join(" ").toLowerCase().includes(query)
  })
}
