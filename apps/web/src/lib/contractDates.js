export function calculateEndDate(startDateValue, installmentsValue) {
  const [day, month, year] = startDateValue.split("/").map(Number)
  const startDate = new Date(year, month - 1, day)
  const installments = Number(installmentsValue)

  if (Number.isNaN(startDate.getTime()) || !Number.isFinite(installments) || installments < 1) {
    return ""
  }

  const endDate = new Date(startDate)

  endDate.setMonth(endDate.getMonth() + installments)
  endDate.setDate(endDate.getDate() - 1)

  return new Intl.DateTimeFormat("es-AR").format(endDate)
}

export function parseContractDate(value) {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(value ?? "").trim())
  if (!match) return null
  const [, day, month, year] = match.map(Number)
  const date = new Date(0)
  date.setUTCFullYear(year, month - 1, day)
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return date
}

function monthDeadline(year, month, day) {
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return Date.UTC(year, month, Math.min(day, lastDay))
}

export function isRecentlyFinalized(value, today = new Date()) {
  const end = parseContractDate(value)
  if (!end) return false
  const current = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
  const lastVisibleDay = monthDeadline(end.getUTCFullYear(), end.getUTCMonth() + 1, end.getUTCDate())
  return end < current && current <= lastVisibleDay
}

export function contractEndStatus(value, today = new Date(), terminationDate) {
  const end = parseContractDate(value)
  const year = today.getFullYear()
  const month = today.getMonth()
  const day = today.getDate()
  const termination = terminationDate?.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3/$2/$1")
  const terminatedOn = parseContractDate(termination)
  const current = Date.UTC(year, month, day)
  if (terminatedOn && terminatedOn <= current && (!end || terminatedOn < end)) return "terminated"
  if (!end) return null
  if (end < current) return "finalized"
  if (end <= monthDeadline(year, month + 1, day)) return "oneMonth"
  if (end <= monthDeadline(year, month + 2, day)) return "twoMonths"
  return null
}

// La fecha de fin es inclusiva. Un tramo final incompleto cuenta como un mes.
export function contractProgress(startValue, endValue, today = new Date()) {
  const start = parseContractDate(startValue)
  const end = parseContractDate(endValue)
  if (!start || !end || end < start) return null

  const year = start.getUTCFullYear()
  const month = start.getUTCMonth()
  const anniversary = months => monthDeadline(year, month + months, start.getUTCDate())
  const distance = date => (date.getUTCFullYear() - year) * 12 + date.getUTCMonth() - month
  const afterEnd = new Date(end)
  afterEnd.setUTCDate(end.getUTCDate() + 1)
  const span = distance(afterEnd)
  const total = span + Number(anniversary(span) < afterEnd)
  const current = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()))
  const elapsed = distance(current)
  const completed = current > end ? total : Math.max(0, elapsed - Number(current < anniversary(elapsed)))
  return { completed, remaining: total - completed, percent: Math.floor(completed * 100 / total) }
}

export function isProgressInactive({ status, end, terminationDate }, today = new Date()) {
  const result = contractEndStatus(end, today, terminationDate)
  return status === "EXPIRED" || result === "finalized" || result === "terminated"
}
