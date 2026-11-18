import { createSettlementPdf } from "./settlementPdf.js"

const formatAmount = new Intl.NumberFormat('es-AR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

function paymentDeductionItem(deduction) {
  const description = deduction.candidates.length === 1
    ? deduction.candidates[0].description
    : 'Descuento sin descripción identificada'
  const amount = formatAmount.format(Number(deduction.amount))
  return { description, amount }
}

// Export only saved source values. Never use the current contract or infer items.
export function legacyReceiptLines(receipt) {
  const snapshot = receipt.snapshot ?? {}
  const original = snapshot.original ?? {}
  const lines = [
    `HISTORICO - RECIBO Nro ${snapshot.originalNumber ?? receipt.receipt}`,
    'Exportacion de datos del sistema anterior. No es el PDF original.',
    `Inquilino: ${snapshot.tenantName ?? receipt.personName ?? 'No informado'}`,
    `Propiedad: ${snapshot.propertyAddress || 'No informada'}`,
    `Carpeta: ${snapshot.folder ?? 'No informada'}`,
    `Origen: Recibos, fila ${snapshot.sourceRow ?? '-'}, ID ${snapshot.sourceId ?? '-'}`,
    '',
  ]
  if (snapshot.reviewReasons?.length) lines.push('REVISAR: importes faltantes o que no concilian. Se conservan los originales.', '')
  const deduction = snapshot.paymentDeduction
  if (snapshot.paymentDetails?.length || deduction) {
    lines.push('Detalle de pagos - Movimientos registrados', '')
    if (deduction) {
      const candidate = deduction.candidates.length === 1 ? deduction.candidates[0] : null
      const { description, amount } = paymentDeductionItem(deduction)
      lines.push(`${description}: ${amount} | Vencimiento: No informado`)
      lines.push(`Origen: Recibos, fila ${deduction.auxiliaryRow}, ID ${deduction.auxiliaryId}`)
      if (candidate) {
        lines.push(`Resumen del propietario, fila ${candidate.sourceRow}: ${candidate.description}`)
      }
      lines.push('')
    }
    for (const detail of snapshot.paymentDetails ?? []) {
      lines.push(
        `Descripcion: ${detail.description ?? 'No informada'}`,
        `Vencimiento: ${detail.dueDate ?? 'No informado'} | Fecha de movimiento: ${detail.date ?? 'No informada'}`,
        `Ingreso: ${detail.income ?? 'No informado'} | Egreso: ${detail.expense ?? 'No informado'} | Fila: ${detail.sourceRow}`,
        '',
      )
    }
  }
  for (const field of ['Id Recibo', 'Fecha Alta', 'Contrato', 'Total', 'MontoPagado', 'SaldoInquilino', 'MontoPagadoA', 'MontoPagadoB', 'SaldoA', 'SaldoB', 'Alquiler', 'Punitorios', 'Periodo-Mes', 'PeriodoTXT', 'PeridoDeudaTXT', 'Conceptos', 'Obs', 'txtcomprobante', 'Anulado']) {
    lines.push(`${field}: ${original[field] || 'No informado'}`)
  }
  return lines
}

export function createLegacyReceiptPdf(receipt) {
  const snapshot = receipt.snapshot ?? {}
  const original = snapshot.original ?? {}
  const saved = key => original[key] === null || original[key] === undefined || original[key] === ''
    ? null : String(original[key])
  const cancelled = receipt.cancelled || snapshot.cancelled || original.Anulado === 'VERDADERO'
  const period = saved('PeriodoTXT') ?? saved('Periodo-Mes') ?? 'No informado'
  const total = saved('Total')
  const deduction = snapshot.paymentDeduction && paymentDeductionItem(snapshot.paymentDeduction)
  // The importer checks that the auxiliary amount plus its discount equals this total.
  const beforeDeduction = deduction && total !== null
    ? formatAmount.format(Number(total.replaceAll('.', '').replace(',', '.')) - Number(snapshot.paymentDeduction.amount))
    : null
  return createSettlementPdf({
    variant: 'receipt',
    historical: {
      cancelled,
      description: `Reproduccion del recibo importado. Propiedad: ${snapshot.propertyAddress || 'No informada'}. Periodo: ${period}. No es el PDF original.`,
    },
    contract: {
      owner: snapshot.ownerName || 'No informado en el registro',
      tenant: snapshot.tenantName || receipt.personName || 'No informado',
      address: snapshot.propertyAddress || 'No informada',
    },
    receiptNumber: snapshot.originalNumber ?? receipt.receipt,
    date: saved('Fecha Alta') ?? 'No informada',
    total, paidAmount: saved('MontoPagado'), balance: saved('SaldoInquilino'),
    items: [{
      apply: true, dueDate: 'No informado',
      description: deduction ? 'Importe antes del descuento' : 'Importe registrado en el recibo',
      edit: beforeDeduction ?? total, penaltyAmount: '—', totalAmount: beforeDeduction ?? total,
    }, ...(deduction ? [{
      apply: true, dueDate: 'No informado', description: deduction.description,
      edit: deduction.amount, penaltyAmount: '—', totalAmount: deduction.amount,
    }] : [])],
    notes: [
      snapshot.paymentDetails?.length || snapshot.paymentDeduction
        ? 'Ver descripcion, vencimiento e importes de cada movimiento en Detalle de pagos.'
        : 'Reproduccion de datos importados. No es el PDF original. Ver detalle en las paginas siguientes.',
      ...(snapshot.reviewReasons?.length ? ['REVISAR: importes faltantes o que no concilian; se conservan los originales.'] : []),
    ],
    appendixLines: legacyReceiptLines(receipt),
  })
}
