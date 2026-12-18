import { parseContractDate } from './contractDates.js'

const argentinaDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' })

export function rentalToday() {
  return argentinaDate.format(new Date())
}

function periodDate(start, months) {
  const month = start.getUTCMonth() + months
  const year = start.getUTCFullYear()
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  const day = Math.min(last, start.getUTCDate())
  return new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10)
}

const pesos = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 })

export function adjustedRents(rows, boundaries, startDate, type, indices, today = rentalToday()) {
  const start = parseContractDate(startDate)
  if (!start || !['ICL', 'IPC'].includes(type)) return rows

  // Mantener la última base manual evita acumular redondeos.
  let base = 0
  let from
  return boundaries.map((_, i) => {
    const row = rows[i] ?? {}
    const months = Number(boundaries[i - 1] ?? 0)
    const due = periodDate(start, months)
    const to = type === 'IPC' ? periodDate(start, months - 2).slice(0, 7) : due
    if (!i || (!row.adjustment && (row.rent || row.manual))) {
      base = Number(String(row.rent ?? '').replace(/[$.\s]/g, '').replace(',', '.'))
      from = to
      return row
    }
    if (due > today) {
      return { ...row, rent: '', adjustment: undefined, pendingUntil: due }
    }
    const previous = row.adjustment
    const same = previous?.type === type && previous.from === from && previous.to === to && previous.base === base
    const initial = indices?.[from]
    const final = indices?.[to]
    if (!(base > 0 && initial > 0 && final > 0)) {
      return same ? row : { ...row, rent: '', adjustment: undefined }
    }
    return {
      ...row,
      pendingUntil: undefined,
      rent: '$ ' + pesos.format(Math.round(base * final / initial)),
      adjustment: { type, base, from, to, initial, final },
    }
  })
}
