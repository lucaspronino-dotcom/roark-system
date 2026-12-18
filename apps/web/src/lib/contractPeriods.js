export function getPeriodRows(installmentsValue, adjustmentValue) {
  const installments = Math.max(0, Math.floor(installmentsValue || 0))
  const rawAdjustment = Math.floor(adjustmentValue || 0)
  const adjustment = Math.min(12, Math.max(0, rawAdjustment))
  const rows = []

  if (adjustment === 0) {
    return installments > 0 ? [installments] : []
  }

  for (
    let untilInstallment = adjustment;
    untilInstallment <= installments;
    untilInstallment += adjustment
  ) {
    rows.push(untilInstallment)
  }

  if (installments > 0 && rows.at(-1) !== installments) {
    rows.push(installments)
  }

  return rows
}

export function contractPeriodRows(periods) {
  const rows = Array.isArray(periods?.rows) ? periods.rows : []
  const installments = Number(periods?.installments)
  const interval = Number(periods?.adjustmentInterval)
  if (!Number.isSafeInteger(installments) || installments <= 0 ||
      periods.adjustmentInterval == null || periods.adjustmentInterval === '' ||
      !Number.isInteger(interval) || interval < 0 || interval > 12) return rows

  // El alquiler corresponde al inicio del tramo, aunque cambie su cuota final.
  const byStart = new Map()
  let start = 1
  for (const row of rows) {
    byStart.set(start, row)
    start = Number(row.untilInstallment) + 1
  }
  return getPeriodRows(installments, interval).map((untilInstallment, index, ends) => ({
    ...byStart.get((ends[index - 1] ?? 0) + 1),
    untilInstallment,
  }))
}
