import { BadRequestException, ServiceUnavailableException } from "@nestjs/common"

type Series = Record<string, number>
const cache = new Map<string, { expires: number; data: Promise<Series> }>()

async function download(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(10000) })
  if (!response.ok) throw new Error("Index download failed")
  return response
}

async function ipc(): Promise<Series> {
  const response = await download("https://www.indec.gob.ar/ftp/cuadros/economia/serie_ipc_divisiones.csv")
  const values: Series = {}
  for (const line of (await response.text()).split(/\r?\n/)) {
    const [code, , , month, raw, , , region] = line.split(";")
    if (code !== "0" || region !== "Nacional" || !/^\d{6}$/.test(month)) continue
    const value = Number(raw.replace(",", "."))
    if (Number.isFinite(value) && value > 0) values[month.slice(0, 4) + "-" + month.slice(4)] = value
  }
  return values
}

async function icl(): Promise<Series> {
  const values: Series = {}
  let offset = 0
  const url = "https://api.bcra.gob.ar/estadisticas/v4.0/Monetarias/40"
  while (true) {
    const response = await download(offset ? url + "?offset=" + offset : url)
    const { metadata, results } = await response.json()
    const page = results[0].detalle
    if (!page.length || metadata.resultset.offset !== offset || results[0].idVariable !== 40) {
      throw new Error("Invalid ICL series")
    }
    for (const { fecha, valor } of page) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(fecha) && Number.isFinite(valor) && valor > 0) values[fecha] = valor
    }
    offset += page.length
    if (offset >= metadata.resultset.count) return values
  }
}

export function getRentIndices(type: string) {
  if (type !== "IPC" && type !== "ICL") throw new BadRequestException()
  const cached = cache.get(type)
  if (cached && cached.expires > Date.now()) return cached.data
  const data = (type === "IPC" ? ipc() : icl()).then(values => {
    if (!Object.keys(values).length) throw new Error("Empty series")
    return values
  }).catch(() => {
    cache.delete(type)
    throw new ServiceUnavailableException("No se pudo consultar el índice")
  })
  cache.set(type, { expires: Date.now() + 3600000, data })
  return data
}
