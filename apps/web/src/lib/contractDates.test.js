import assert from "node:assert/strict"
import test from "node:test"

import { calculateEndDate, contractEndStatus, contractProgress, isProgressInactive } from "./contractDates.js"

const cases = [
  ["contrato de 12 meses: incluye el último mes", "1/11/2026", "12", "31/10/2027"],
  ["contrato de una cuota: cubre un mes", "1/11/2026", "1", "30/11/2026"],
  ["contrato de 24 meses: cruza años", "1/1/2026", "24", "31/12/2027"],
  ["febrero de un año bisiesto", "1/2/2028", "1", "29/2/2028"],
  ["febrero de un año no bisiesto", "1/2/2027", "1", "28/2/2027"],
  ["inicio a mitad de mes", "15/11/2026", "12", "14/11/2027"],
  ["sin fecha de inicio", "", "12", ""],
  ["sin cuotas", "1/11/2026", "", ""],
  ["cantidad de cuotas inválida", "1/11/2026", "abc", ""],
]

for (const [description, start, installments, expected] of cases) {
  test(description, () => {
    assert.equal(calculateEndDate(start, installments), expected)
  })
}

test("avisa con uno y dos meses calendario inclusive", () => {
  const today = new Date(2026, 11, 10, 18)
  for (const [end, expected] of [
    ["9/12/2026", "finalized"],
    ["10/12/2026", "oneMonth"],
    ["10/1/2027", "oneMonth"],
    ["11/1/2027", "twoMonths"],
    ["10/2/2027", "twoMonths"],
    ["11/2/2027", null],
    ["31/1/2027", "twoMonths"],
    ["32/1/2027", null],
    ["", null],
  ]) {
    assert.equal(contractEndStatus(end, today), expected, end)
  }
})

test("ajusta el límite al último día de un mes más corto", () => {
  const today = new Date(2028, 0, 31)
  assert.equal(contractEndStatus("29/2/2028", today), "oneMonth")
  assert.equal(contractEndStatus("1/3/2028", today), "twoMonths")
})

test("avance por fechas: antes, durante y después del contrato", () => {
  const progress = date => contractProgress("15/11/2026", "14/11/2027", date)
  assert.deepEqual(progress(new Date(2026, 9, 1)), { completed: 0, remaining: 12, percent: 0 })
  assert.equal(progress(new Date(2027, 4, 14)).completed, 5)
  assert.deepEqual(progress(new Date(2027, 4, 15)), { completed: 6, remaining: 6, percent: 50 })
  assert.equal(progress(new Date(2027, 10, 14)).remaining, 1)
  assert.deepEqual(progress(new Date(2027, 10, 15)), { completed: 12, remaining: 0, percent: 100 })
})

test("avance con febrero bisiesto, último tramo parcial y fechas inválidas", () => {
  assert.equal(contractProgress("31/1/2028", "30/3/2028", new Date(2028, 1, 29)).completed, 1)
  assert.equal(contractProgress("1/1/2026", "10/3/2026", new Date(2026, 2, 1)).remaining, 1)
  assert.equal(contractProgress("31/2/2026", "1/3/2026"), null)
  assert.equal(contractProgress("1/2/2026", "1/1/2026"), null)
  assert.equal(contractProgress("", ""), null)
})

test("avance vacío por vencimiento o rescisión, incluido el formato importado", () => {
  const today = new Date(2026, 11, 17)
  const inactive = fields => isProgressInactive({ end: "31/12/2027", ...fields }, today)
  assert.equal(inactive({ status: "EXPIRED" }), true)
  assert.equal(inactive({ end: "16/12/2026" }), true)
  assert.equal(inactive({ terminationDate: "16/12/2026" }), true)
  assert.equal(inactive({ terminationDate: "2026-12-16" }), true)
  assert.equal(inactive({ terminationDate: "18/12/2026" }), false)
  assert.equal(inactive({ end: "17/12/2026" }), false)
})

test("carpeta 5: la rescisión efectiva prevalece sobre el fin previsto", () => {
  const today = new Date(2026, 11, 17)
  const end = "31/12/2027"
  assert.equal(contractEndStatus(end, today, "1/10/2026"), "terminated")
  assert.equal(contractEndStatus(end, today, "2026-12-17"), "terminated")
  assert.equal(contractEndStatus(end, today, "18/12/2026"), null)
  assert.equal(contractEndStatus(end, today, ""), null)
})

test("la causa de cierre se conserva después del fin previsto", () => {
  const today = new Date(2029, 0, 1)
  assert.equal(contractEndStatus("31/8/2028", today, "1/10/2026"), "terminated")
  assert.equal(contractEndStatus("31/8/2028", today, "31/8/2028"), "finalized")
  assert.equal(contractEndStatus("31/8/2028", today, "1/9/2028"), "finalized")
})
