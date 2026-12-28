import { roundSettlementAmount } from "./settlementMoney.js"
import { DEFAULT_SHOW_EXPIRED } from './contractFilters.js'
import { getRegularConceptAmount, regularConceptApplies, resolveRegularConcepts } from './regularConcepts.js'

export const serviceLabels = {
  electricity: 'Luz',
  water: 'Agua',
  gas: 'Gas',
  internet: 'Internet',
  urban: 'Servicio urbano',
  expenses: 'Expensas',
  miscellaneous: 'Gastos varios',
}
export const supplies = ['water', 'electricity', 'gas']

export function parseSupplyPercentage(value) {
  const text = String(value).trim().replace(',', '.')
  return /^\d{1,3}(?:\.\d{1,2})?$/.test(text) && Number(text) <= 100 ? Number(text) : NaN
}

export const serviceCategories = Object.keys(serviceLabels)

export function monthlySupply(contract, cell) {
  return (contract.supplyNumbers ?? contract.settings?.supplyNumbers)?.[cell.category]?.trim()
}

export function monthlyCellTitle(contract, cell) {
  const number = monthlySupply(contract, cell)
  return [
    number && `Suministro de ${serviceLabels[cell.category].toLowerCase()}: ${number}`,
    cell.ambiguous && 'Revisá la categoría de los conceptos regulares del contrato',
  ].filter(Boolean).join('\n') || undefined
}

const aliases = {
  electricity: /^(?:(?:consumo|servicio|proporcional) (?:de )?)?(?:luz|electricidad|energia electrica|epec|edesur|edenor)$/,
  water: /^(?:(?:consumo|servicio|proporcional) (?:de )?)?(?:agua|agua corriente|aguas cordobesas|aysa)$/,
  gas: /^(?:(?:consumo|servicio|proporcional) (?:de )?)?(?:gas|gas natural|ecogas|metrogas)$/,
  internet: /^(?:(?:servicio|proporcional) (?:de )?)?internet$/,
  urban: /^(?:servicios? urbanos?|serivicio urbano)(?: departamento| depto| cochera)?$/,
  expenses: /^expensas?(?: ordinarias| \(parquero\)| - parquero)?$/,
  miscellaneous: /^gastos varios$/,
}

export function serviceCategory(concept) {
  if (concept.serviceCategory !== undefined) {
    return Object.hasOwn(serviceLabels, concept.serviceCategory) ? concept.serviceCategory : null
  }
  const detail = normalizeText(concept.detail).replace(/\s+/g, ' ').trim()
    .replace(/^(?:proporcional|proprocional)(?: de)? (?:(?:\d+%|\d+\/\d+) )?/, '')
    .replace(/(?: proporcional)? (?:\d+%|\d+\/\d+)$/, '')
    .replace(/ proporcional$/, '')
  return serviceCategories.find(category => aliases[category].test(detail)) ?? null
}

export function normalizeText(value) {
  return String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
}

export function monthlyPeriod(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

export function monthlyDate(period) {
  const [year, month] = period.split('-').map(Number)
  return new Date(year, month - 1, 1)
}

function contractDate(value) {
  const text = String(value)
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  const [day, month, year] = (iso ? [iso[3], iso[2], iso[1]] : text.split('/')).map(Number)
  const date = new Date(year, month - 1, day)
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null
}

function contractEnd(contract) {
  const end = contractDate(contract.end)
  const termination = contractDate(contract.settings?.termination?.date)
  return end && termination && termination < end ? termination : end
}

export function isContractInMonth(contract, date) {
  const start = contractDate(contract.startDate)
  const end = contractEnd(contract)
  return Boolean(start && end && start <= new Date(date.getFullYear(), date.getMonth() + 1, 0) && end >= date)
}

export function isMonthlyContractVisible(contract, date, { showExpired = DEFAULT_SHOW_EXPIRED, today = new Date() } = {}) {
  const day = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  return isContractInMonth(contract, date) &&
    (showExpired || (contract.status !== 'Vencido' && contractEnd(contract) >= day))
}

export function parseServiceAmount(value) {
  const text = String(value).trim().replace(/^\$\s*/, '')
  if (!/^(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,2})?$/.test(text) && !/^\d+\.\d{1,2}$/.test(text)) return NaN
  const amount = Number(/^\d+\.\d{1,2}$/.test(text) ? text : text.replaceAll('.', '').replace(',', '.'))
  return amount <= 999999999999 ? roundSettlementAmount(amount) : NaN
}

export function getMonthlyAmount(settings, category, concept, period) {
  const entries = settings?.monthlyServices ?? {}
  const current = entries[period]?.[category]
  const previousPeriod = Object.keys(entries).filter(key => key < period && !entries[key][category]?.single &&
    entries[key][category]?.conceptId === concept.id).sort().at(-1)
  const previous = roundSettlementAmount(previousPeriod ? entries[previousPeriod][category].amount : Math.abs(getRegularConceptAmount(concept)))
  const updated = current?.conceptId === concept.id && !current.single
  return { amount: updated ? roundSettlementAmount(current.amount) : previous, previous, updated, ...(updated && current.source ? { source: current.source } : {}) }
}

function isEditableConcept(concept, date, contract) {
  return regularConceptApplies(concept, date, contract) && Number.isFinite(getRegularConceptAmount(concept)) &&
    (concept.tenantEffect !== 'none' || Boolean(concept.ownerEffect && concept.ownerEffect !== 'none'))
}

function ambiguousCategories(concepts) {
  return new Set(concepts.flatMap(concept => {
    if (concept.serviceCategory !== undefined) return []
    const parts = normalizeText(concept.detail).split(/\s+y\s+/)
    return parts.length > 1 ? parts.map(detail => serviceCategory({ detail })).filter(Boolean) : []
  }))
}

export function getMonthlyCells(contract, date) {
  const period = monthlyPeriod(date)
  const concepts = resolveRegularConcepts(contract.settings ?? {}).filter(concept => isEditableConcept(concept, date, contract))
  const ambiguous = ambiguousCategories(concepts)
  return serviceCategories.map(category => {
    const entry = contract.settings?.monthlyServices?.[period]?.[category]
    const matching = concepts.filter(concept => serviceCategory(concept) === category)
    if (ambiguous.has(category) || matching.length > 1 || matching.some(concept => !concept.id) || (entry?.single && matching.length)) return { category, ambiguous: true }
    if (entry?.single) return { category, configured: true, updated: true, ...(entry.source ? { source: entry.source } : {}), amount: roundSettlementAmount(entry.amount), conceptId: entry.conceptId }
    const concept = matching[0]
    if (!concept) return { category }
    return { category, configured: true, conceptId: concept.id, ...getMonthlyAmount(contract.settings, category, concept, period) }
  })
}

export function monthlyConcepts(settings, concepts, date, contract) {
  const period = monthlyPeriod(date)
  const counts = new Map()
  const applicable = concepts.filter(concept => isEditableConcept(concept, date, contract))
  const ambiguous = ambiguousCategories(applicable)
  for (const concept of applicable) {
    const category = serviceCategory(concept)
    if (category) counts.set(category, (counts.get(category) ?? 0) + 1)
  }
  const regular = concepts.map(concept => {
    const category = serviceCategory(concept)
    if (!category || ambiguous.has(category) || counts.get(category) !== 1 || !concept.id || !isEditableConcept(concept, date, contract)) return concept
    const monthly = getMonthlyAmount(settings, category, concept, period)
    if (!Number.isFinite(monthly.amount)) return concept
    const signed = getRegularConceptAmount(concept) < 0 ? -monthly.amount : monthly.amount
    return { ...concept, numericAmount: signed, monthlyCategory: category }
  })
  const singles = Object.entries(settings?.monthlyServices?.[period] ?? {}).flatMap(([category, entry]) => entry.single
    ? [{ id: entry.conceptId, detail: entry.detail, numericAmount: roundSettlementAmount(entry.amount), monthlyCategory: category, tenantEffect: 'addToPayment', ownerEffect: 'none' }]
    : [])
  return [...regular, ...singles].map(concept => {
    const category = concept.monthlyCategory
    if (!supplies.includes(category)) return concept
    const percent = parseSupplyPercentage(settings?.supplyPercentages?.[category])
    if (!Number.isFinite(percent) || percent === 100) return concept
    const bill = Math.abs(concept.numericAmount)
    const share = roundSettlementAmount(bill * Math.round(percent * 100) / 10000)
    return { ...concept, bill, percent, numericAmount: concept.numericAmount < 0 ? -share : share }
  })
}

export function nextMonthlyCell(rows, row, column, key, backwards = false) {
  const editable = rows.flatMap((item, r) => item.locked ? [] : item.cells.flatMap((cell, c) =>
    cell.configured && !cell.ambiguous ? [{ row: r, column: c }] : []))
  if (key === 'Enter') return editable.find(cell => cell.row > row)
  if (backwards) return editable.findLast(cell => cell.row < row || (cell.row === row && cell.column < column))
  return editable.find(cell => cell.row > row || (cell.row === row && cell.column > column))
}

export function planMonthlyPaste(text, rows, rowIndex, columnIndex, filtered = false) {
  const matrix = text.replaceAll('\r', '').replace(/\n+$/, '').split('\n').map(line => line.split('\t'))
  if ((filtered && matrix.length > 1) || matrix.some(line => line.length !== matrix[0].length)) {
    throw new Error('Pegá un bloque rectangular y quitá la búsqueda y mostrá todos los contratos del período para pegar varias filas.')
  }
  return matrix.flatMap((line, r) => {
    const row = rows[rowIndex + r]
    return line.flatMap((value, c) => {
      const cell = row?.cells[columnIndex + c]
      if (!cell) throw new Error('El bloque excede los límites de la planilla.')
      if (!value.trim()) return []
      const amount = parseServiceAmount(value)
      if (row.locked || !cell.configured || cell.ambiguous || Number.isNaN(amount)) {
        throw new Error('El bloque contiene un importe inválido o una casilla sin servicio editable.')
      }
      return [{ id: row.id, cell, value, amount }]
    })
  })
}
