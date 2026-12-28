import { parseServiceAmount } from './monthlyServices.js'

export function canCompare(row, cell, draft) {
  return Boolean(cell.configured) && !row.locked && !cell.ambiguous && draft === undefined
}

export function invoicePending(status, supply, row, cell, draft) {
  return ['waiting', 'opening', 'login', 'expired', 'loading', 'navigate'].includes(status) &&
    Boolean(supply) && ['water', 'electricity'].includes(cell.category) && canCompare(row, cell, draft)
}

const normalize = value => value?.trim().replace(/^0+(?=\d+$)/, '')

export function invoicePreview(result, period, category, supply) {
  if (!supply || !['water', 'electricity'].includes(category) || result?.period !== period) return null
  if (result.status === 'error') return { reason: 'No se pudieron leer las facturas' }
  if (result.status !== 'ready') return null
  const matches = result.invoices.filter(item => item.category === category &&
    normalize(item.supply) === normalize(supply))
  if (!matches.length) return { reason: 'Sin factura para ese período' }
  if (matches.length > 1) return { reason: 'Varias facturas para ese período' }
  return { amount: matches[0].amount }
}

export function invoiceInput(preview, row, cell, draft) {
  if (!preview?.amount || !canCompare(row, cell, draft)) return
  const amount = parseServiceAmount(preview.amount)
  if (Number.isFinite(amount) && (!cell.updated || amount !== cell.amount || cell.source !== 'coopelectric')) return preview.amount
}
