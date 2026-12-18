import assert from "node:assert/strict"
import test from "node:test"
import { parseNumber, roundSettlementAmount } from "./settlementMoney.js"

test("cuota 4 de diciembre: Total abonado redondea la participación de la luz al 33 %", () => {
  const total = parseNumber("890.000") + 29450 + 8000 + 32267.07
  assert.equal(roundSettlementAmount(parseNumber(total)), 959717)
  assert.equal(roundSettlementAmount(total - parseNumber("959.717,07")), 0)
  assert.equal(roundSettlementAmount(total - 890000), 69717)
  assert.equal(parseNumber("$ 959.717,07"), 959717.07)
})

test("los importes numéricos no se interpretan como texto con separadores de miles", () => {
  for (const amount of [0, 0.01, 12.5, -12.25, 890000]) assert.equal(parseNumber(amount), amount)
  assert.equal(parseNumber("50,0%"), 50)
  assert.equal(parseNumber(""), 0)
})

test("redondea al peso más cercano con el mismo criterio para cargos y descuentos", () => {
  for (const [value, expected] of [[0.49, 0], [-0.49, 0], [10.5, 11], [-10.5, -11], [12.99, 13]]) {
    assert.equal(roundSettlementAmount(value), expected)
  }
})
