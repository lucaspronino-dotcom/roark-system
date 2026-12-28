import { BadRequestException, ConflictException } from "@nestjs/common"
import { Prisma } from "@prisma/client"

export const serviceLabels = {
  electricity: "Luz",
  water: "Agua",
  gas: "Gas",
  internet: "Internet",
  urban: "Servicio urbano",
  expenses: "Expensas",
  miscellaneous: "Gastos varios",
}

export type MonthlyEntry = {
  conceptId: string
  amount: number
  source?: "coopelectric"
  detail?: string
  single?: boolean
}

type Change = {
  category: keyof typeof serviceLabels
  conceptId?: string
  amount: number | null
  mode?: "single" | "regular"
  source?: "coopelectric"
  detail?: string
}

export function readMonthlyChanges(body: unknown) {
  const { period, changes } = (body ?? {}) as { period?: unknown; changes?: unknown }
  if (typeof period !== "string" || !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(period) ||
      !Array.isArray(changes) || !changes.length || changes.length > 7) {
    throw new BadRequestException("Período o cambios inválidos")
  }

  const categories = new Set<string>()
  for (const change of changes) {
    if (!change || typeof change.category !== "string" || !Object.hasOwn(serviceLabels, change.category) ||
        categories.has(change.category) ||
        (change.source !== undefined && (change.source !== "coopelectric" ||
          !["water", "electricity"].includes(change.category) || !change.conceptId || change.amount === null)) ||
        (change.amount !== null && (typeof change.amount !== "number" || change.amount < 0 ||
          change.amount > 999999999999 || Number(change.amount.toFixed(2)) !== change.amount)) ||
        (change.conceptId !== undefined && (typeof change.conceptId !== "string" || !change.conceptId || change.conceptId.length > 150)) ||
        (change.mode !== undefined && !["single", "regular"].includes(change.mode)) ||
        (change.detail !== undefined && (typeof change.detail !== "string" || change.detail.length > 160))) {
      throw new BadRequestException("Servicio o importe inválido")
    }
    categories.add(change.category)
  }
  return { period, changes: changes as Change[] }
}

export async function lockContract(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT id FROM contracts WHERE id = ${id}::uuid FOR UPDATE`
}

type RegularConcept = {
  id?: string
  serviceCategory?: string | null
  detail?: string
  amount?: string
  numericAmount?: number
  startDate?: string
  endDate?: string
  selectedMonths?: number[]
  importError?: string
  tenantEffect?: string
  ownerEffect?: string
}

type Settings = {
  monthlyServicesRevision?: number
  monthlyServices?: Record<string, Record<string, MonthlyEntry>>
  regularConcepts?: RegularConcept[]
  legacyConceptsVersion?: number
  processedTenantItems?: string[]
  legacy?: { fixedConcepts?: Array<{ "ID Concepto": string }>; reconciliationRequired?: boolean }
}

export function applyMonthlyChanges(settingsJson: Prisma.JsonValue, period: string, changes: Change[]) {
  const settings = (settingsJson ?? {}) as Settings
  const monthlyServices = { ...settings.monthlyServices }
  const entries = { ...monthlyServices[period] }
  const regularConcepts = [...(settings.regularConcepts ?? [])]
  let changed = false
  for (const { category, conceptId, amount, mode, detail, source } of changes) {
    const entry = entries[category]
    if (amount === null) {
      if (entry && entry.conceptId === conceptId) {
        delete entries[category]
        changed = true
      }
      continue
    }
    const generatedId = `monthly-service:${category}:${period}`
    const targetId = conceptId ?? generatedId
    if (entry && entry.conceptId !== targetId && (entry.single || !conceptId)) {
      throw new ConflictException("El servicio cambió. Volvé a abrir el período.")
    }
    const concept = regularConcepts.find(item => item.id === targetId)
    if (concept?.serviceCategory !== undefined && concept.serviceCategory !== category) {
      throw new ConflictException("La categoría del concepto cambió")
    }
    const [year, month] = period.split("-").map(Number)
    const monthFirst = year * 10000 + month * 100 + 1
    const monthLast = monthFirst + new Date(Date.UTC(year, month, 0)).getUTCDate() - 1
    if (concept?.importError || (concept?.startDate && dateKey(concept.startDate) > monthLast) ||
        (concept?.endDate && dateKey(concept.endDate) < monthFirst) ||
        (concept?.selectedMonths && !concept.selectedMonths.includes(month))) {
      throw new ConflictException("El concepto no está vigente para el período")
    }
    const legacy = settings.legacyConceptsVersion !== 1 && settings.legacy?.fixedConcepts?.some(
      row => `legacy-fixed:${row["ID Concepto"]}` === targetId,
    )
    const single = entry?.single || (!conceptId && mode === "single")
    const description = detail?.trim() || entry?.detail || serviceLabels[category]
    if (!concept && !legacy && !single) {
      if (conceptId || mode !== "regular") throw new ConflictException("Seleccioná cómo incorporar el servicio")
      if (regularConcepts.some(item => item.serviceCategory === category && !item.endDate)) {
        throw new ConflictException("Ya existe un concepto regular para ese servicio. Revisá su vigencia.")
      }
      regularConcepts.push({
        id: targetId, serviceCategory: category,
        detail: description, amount: new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" }).format(amount),
        numericAmount: amount, startDate: `1/${month}/${year}`, tenantEffect: "addToPayment", ownerEffect: "none",
      })
    }
    if (entry?.conceptId !== targetId || entry.amount !== amount || entry.source !== source || Boolean(entry.single) !== Boolean(single) ||
        (single && entry.detail !== description)) {
      entries[category] = { conceptId: targetId, amount, ...(source ? { source } : {}), ...(single ? { single, detail: description } : {}) }
      changed = true
    }
  }
  if (Object.keys(entries).length) monthlyServices[period] = entries
  else delete monthlyServices[period]
  return {
    ...settings, regularConcepts, monthlyServices,
    monthlyServicesRevision: (settings.monthlyServicesRevision ?? 0) + Number(changed),
  } as Prisma.InputJsonObject
}

function dateKey(value: string) {
  const [day, month, year] = value.split("/").map(Number)
  return year * 10000 + month * 100 + day
}
