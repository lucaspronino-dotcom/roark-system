import { useEffect, useMemo, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { ContractFiltersDrawer } from "@/components/ContractFiltersDrawer"
import { DEFAULT_SHOW_EXPIRED } from "@/lib/contractFilters"
import { Input } from "@/components/ui/input"
import { requiresSettlementReview } from "@/lib/legacyMigration"
import { getPendingFrom } from "@/lib/periodPreferences"
import { sortContracts } from "@/lib/contractSorting"
import {
  getMonthlyCells, isContractInMonth, isMonthlyContractVisible, monthlyCellTitle, monthlyDate, monthlyPeriod, nextMonthlyCell,
  normalizeText, parseServiceAmount, planMonthlyPaste, serviceLabels,
} from "@/lib/monthlyServices"
import { getContracts, getMonthlyLocks, saveMonthlyServices } from "@/services/contractsService"

const draftKey = "roark:monthly-services:pending"
const money = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 })
const tableClass = "w-full table-fixed border-separate border-spacing-0 text-sm md:min-w-[66rem]"
const cellKey = (period, id, category) => `${period}|${id}|${category}`

function MonthlyColumns() {
  return (
    <colgroup className="max-md:hidden">
      <col className="w-24" />
      <col className="w-48" />
      {Object.keys(serviceLabels).map(category => <col key={category} />)}
    </colgroup>
  )
}

function MonthlyColumnHeadings() {
  return (
    <tr>
      <th scope="col" className="sticky left-0 z-10 border-b bg-card px-2 py-2">Carpeta</th>
      <th scope="col" className="sticky left-24 z-10 border-b bg-card px-2 py-2">Inquilino</th>
      {Object.entries(serviceLabels).map(([category, label]) => <th scope="col" className="border-b px-2 text-right" key={category}>{label}</th>)}
    </tr>
  )
}

function readDrafts() {
  try {
    return JSON.parse(sessionStorage.getItem(draftKey)) ?? {}
  } catch {
    return {}
  }
}

export default function MonthlySettlements({ onBack }) {
  const [period, setPeriod] = useState(monthlyPeriod)
  const [showExpired, setShowExpired] = useState(DEFAULT_SHOW_EXPIRED)
  const [search, setSearch] = useState("")
  const [contracts, setContracts] = useState([])
  const [locks, setLocks] = useState({})
  const [loaded, setLoaded] = useState(false)
  const [drafts, setDrafts] = useState(readDrafts)
  const [saving, setSaving] = useState(0)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState("")
  const [choice, setChoice] = useState(null)
  const [detail, setDetail] = useState("")
  const draftsRef = useRef(drafts)
  const jobs = useRef(new Map())
  const submitted = useRef(new Map())
  const inputs = useRef(new Map())
  const headings = useRef(null)
  const serviceChoice = useRef(null)

  useEffect(() => {
    if (choice && window.matchMedia("(width >= 48rem)").matches) {
      serviceChoice.current?.scrollIntoView({ block: "nearest" })
    }
  }, [choice])

  useEffect(() => {
    let active = true
    Promise.all([getContracts(), getMonthlyLocks()]).then(([records, locked]) => {
      if (!active) return
      setContracts(records)
      setLocks(locked)
      setLoaded(true)
    }).catch(error => { if (active) setError(error.message) })
    return () => { active = false }
  }, [])

  const periodRows = useMemo(() => {
    const date = monthlyDate(period)
    const [year, month] = period.split("-")
    return sortContracts(contracts, { field: "folder", direction: "asc" })
      .filter(contract => isContractInMonth(contract, date))
      .map(contract => {
        const processed = contract.settings?.processedTenantItems?.some(key => key.startsWith(`${year}-${Number(month)}|`))
        const cutoff = getPendingFrom(contract, new Date())
        const issued = locks[contract.id]?.[period]
        const locked = Boolean(issued || processed || requiresSettlementReview(contract) || (cutoff && date < cutoff))
        const cells = getMonthlyCells(contract, date).map(cell =>
          cell.conceptId && issued && Object.hasOwn(issued, cell.conceptId)
            ? { ...cell, amount: issued[cell.conceptId] }
            : cell,
        )
        return { ...contract, locked, cells }
      })
  }, [contracts, locks, period])
  const query = normalizeText(search).trim()
  const date = monthlyDate(period)
  const today = new Date()
  const visiblePeriodRows = periodRows.filter(contract => isMonthlyContractVisible(contract, date, { showExpired, today }))
  const rows = visiblePeriodRows.filter(contract =>
    normalizeText([contract.folder, contract.tenant, contract.address].join(" ")).includes(query),
  )

  function storeDrafts(next) {
    draftsRef.current = next
    setDrafts(next)
    try {
      sessionStorage.setItem(draftKey, JSON.stringify(next))
    } catch {
      setError("El navegador no pudo respaldar los cambios pendientes.")
    }
  }

  function writeDraft(id, category, text) {
    const key = cellKey(period, id, category)
    const next = { ...draftsRef.current }
    if (text === undefined) delete next[key]
    else next[key] = text
    storeDrafts(next)
  }

  function send(id, entries) {
    const changes = entries.filter(({ key, text }) => submitted.current.get(key)?.text !== text)
    if (!changes.length) return
    changes.forEach(change => submitted.current.set(change.key, change))
    setSaving(count => count + 1)
    setSaved(false)
    setError("")
    const job = (jobs.current.get(id) ?? Promise.resolve()).then(async () => {
      try {
        const contract = await saveMonthlyServices(id, period, changes.map(({ payload }) => payload))
        setContracts(current => current.map(item => item.id === id ? contract : item))
        const next = { ...draftsRef.current }
        for (const change of changes) {
          if (submitted.current.get(change.key) === change && next[change.key] === change.text) delete next[change.key]
        }
        storeDrafts(next)
        setSaved(true)
      } catch (error) {
        setError(error.message)
      } finally {
        for (const change of changes) {
          if (submitted.current.get(change.key) === change) submitted.current.delete(change.key)
        }
        setSaving(count => count - 1)
      }
    })
    jobs.current.set(id, job)
  }

  function getChange(row, cell, mode, description) {
    const key = cellKey(period, row.id, cell.category)
    const text = draftsRef.current[key]
    if (row.locked || cell.ambiguous || text === undefined) return
    if (!cell.configured && text === "") {
      writeDraft(row.id, cell.category, undefined)
      return
    }
    const amount = text === null ? null : parseServiceAmount(text)
    if (Number.isNaN(amount)) {
      setError("Ingresá un importe válido en pesos.")
      return
    }
    if (amount === cell.amount && !submitted.current.has(key)) {
      writeDraft(row.id, cell.category, undefined)
      return
    }
    if (!cell.configured && !mode && amount !== null) {
      setChoice({ row, cell })
      setDetail("")
      return
    }
    return {
      key, text, payload: { category: cell.category, conceptId: cell.conceptId, amount, mode, detail: description },
    }
  }

  function commit(row, cell, mode, description) {
    const change = getChange(row, cell, mode, description)
    if (change) send(row.id, [change])
  }

  function saveAll() {
    for (const row of periodRows) {
      const changes = row.cells.filter(cell => cell.configured).map(cell => getChange(row, cell)).filter(Boolean)
      if (changes.length) send(row.id, changes)
    }
    const unconfigured = periodRows.find(row => !row.locked && row.cells.some(cell => !cell.configured &&
      !cell.ambiguous && draftsRef.current[cellKey(period, row.id, cell.category)] !== undefined))
    const cell = unconfigured?.cells.find(cell => !cell.configured && !cell.ambiguous &&
      draftsRef.current[cellKey(period, unconfigured.id, cell.category)] !== undefined)
    if (cell) commit(unconfigured, cell)
  }

  function navigate(event, row, cell, rowIndex, columnIndex) {
    if (event.key === "Escape") {
      writeDraft(row.id, cell.category, undefined)
      setChoice(null)
      return
    }
    if (event.key !== "Tab" && event.key !== "Enter") return
    if (event.key === "Enter") event.preventDefault()
    // Close the phone keyboard after confirming an amount.
    if (event.key === "Enter" && window.matchMedia("(width < 48rem)").matches) {
      event.currentTarget.blur()
      return
    }
    commit(row, cell)
    const next = nextMonthlyCell(rows, rowIndex, columnIndex, event.key, event.shiftKey)
    if (!next) {
      if (event.key === "Enter") event.currentTarget.blur()
      return
    }
    event.preventDefault()
    const target = rows[next.row]
    inputs.current.get(cellKey(period, target.id, target.cells[next.column].category))?.focus()
  }

  function paste(event, rowIndex, columnIndex) {
    const text = event.clipboardData.getData("text/plain").replace(/(?:\r?\n)+$/, "")
    if (!/[\t\n]/.test(text)) return
    event.preventDefault()
    try {
      const assignments = planMonthlyPaste(text, rows, rowIndex, columnIndex, Boolean(query) || visiblePeriodRows.length !== periodRows.length)
      const next = { ...draftsRef.current }
      const byContract = new Map()
      for (const { id, cell, value, amount } of assignments) {
        const key = cellKey(period, id, cell.category)
        if (amount === cell.amount && !submitted.current.has(key)) continue
        next[key] = value
        if (!byContract.has(id)) byContract.set(id, [])
        byContract.get(id).push({ key, text: value, payload: { category: cell.category, conceptId: cell.conceptId, amount } })
      }
      storeDrafts(next)
      for (const [id, changes] of byContract) send(id, changes)
    } catch (error) {
      setError(error.message)
    }
  }

  const cells = visiblePeriodRows.flatMap(row => row.cells)
  const updated = cells.filter(cell => cell.updated).length
  const previous = cells.filter(cell => cell.configured && !cell.updated).length
  const pending = Object.keys(drafts).filter(key => key.startsWith(`${period}|`)).length

  return (
    <section className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center gap-3 max-md:grid max-md:grid-cols-[auto_minmax(0,1fr)_auto] max-md:gap-2">
        <Button className="max-md:h-11" variant="outline" onClick={onBack} disabled={saving > 0}>Volver</Button>
        <h1 className="text-xl font-semibold max-md:col-span-2 max-md:text-lg">Liquidador mensual</h1>
        <label className="flex items-center gap-2 text-sm max-md:col-span-3">
          Período
          <Input className="max-md:h-11 max-md:text-base" type="month" value={period} disabled={saving > 0} onChange={event => {
            if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(event.target.value)) return
            setPeriod(event.target.value)
            setChoice(null)
            setSaved(false)
            setError("")
          }} />
        </label>
        <Input className="max-w-72 max-md:col-span-2 max-md:h-11 max-md:max-w-none max-md:text-base" aria-label="Buscar contrato" placeholder="Carpeta, inquilino o propiedad" value={search} onChange={event => setSearch(event.target.value)} />
        <ContractFiltersDrawer showExpired={showExpired} onShowExpiredChange={setShowExpired} triggerClassName="max-md:size-11" monthly />
        <Button className="ml-auto max-md:col-span-3 max-md:h-11 max-md:w-full" onClick={saveAll} disabled={!loaded || !pending || saving > 0}>Guardar cambios</Button>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm" aria-live="polite">
        <span>{query ? `${rows.length} de ` : ""}{visiblePeriodRows.length} contratos</span>
        <span className="text-green-700 dark:text-green-400">{updated} actualizados</span>
        <span className="text-muted-foreground">{previous} con importe anterior</span>
        <span className="rounded bg-muted px-2">Sin servicio</span>
        {pending ? <span>{pending} pendientes</span> : null}
        {saving ? <span>Guardando…</span> : saved && !error ? <span>Guardado correctamente</span> : null}
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">Error: {error}</p> : null}
      {choice ? (
        <div ref={serviceChoice} className="flex flex-wrap items-center gap-2 rounded border bg-card p-2 max-md:sticky max-md:top-2 max-md:z-40 max-md:shadow-md" aria-label="Incorporar servicio">
          <span className="text-sm">{choice.row.folder} · {choice.row.tenant} · {serviceLabels[choice.cell.category]}</span>
          {choice.cell.category === "miscellaneous" ? (
            <Input className="max-w-60 max-md:h-11 max-md:max-w-none max-md:text-base" maxLength={160} aria-label="Descripción del gasto" placeholder="Descripción del gasto" value={detail} onChange={event => setDetail(event.target.value)} />
          ) : null}
          <Button size="sm" className="max-md:h-11" onClick={() => { commit(choice.row, choice.cell, "single", detail); setChoice(null) }}>Solo este período</Button>
          <Button size="sm" className="max-md:h-11" onClick={() => { commit(choice.row, choice.cell, "regular", detail); setChoice(null) }}>Como concepto regular</Button>
          <Button size="sm" className="max-md:h-11" variant="ghost" onClick={() => { writeDraft(choice.row.id, choice.cell.category, undefined); setChoice(null) }}>Cancelar</Button>
        </div>
      ) : null}
      <div className="md:rounded-md md:border md:bg-card">
        {/* The visible header follows the page while the body scrolls sideways. */}
        <div ref={headings} aria-hidden="true" className="sticky top-0 z-30 overflow-hidden rounded-t-md bg-card max-md:hidden">
          <table className={tableClass}>
            <MonthlyColumns />
            <thead className="text-left"><MonthlyColumnHeadings /></thead>
          </table>
        </div>
        <div className="md:overflow-x-auto" onScroll={event => {
          if (headings.current) headings.current.scrollLeft = event.currentTarget.scrollLeft
        }}>
          <table role="table" className={`${tableClass} max-md:block`}>
            <MonthlyColumns />
            <thead role="rowgroup" className="sr-only max-md:hidden"><MonthlyColumnHeadings /></thead>
            <tbody role="rowgroup" className="max-md:grid max-md:gap-3">
              {rows.map((row, rowIndex) => (
                <tr role="row" key={row.id} className="max-md:grid max-md:grid-cols-2 max-md:gap-x-3 max-md:gap-y-2 max-md:rounded-md max-md:border max-md:bg-card max-md:p-3">
                  <th scope="row" role="rowheader" className="sticky left-0 z-20 w-24 border-b bg-card px-2 text-left font-medium max-md:static max-md:col-span-2 max-md:w-auto max-md:border-0 max-md:px-0">{row.folder}</th>
                  <td role="cell" title={row.address} className="sticky left-24 z-20 w-48 border-b bg-card px-2 max-md:static max-md:col-span-2 max-md:w-auto max-md:break-words max-md:px-0 max-md:pb-2">
                    {row.tenant}
                    <span className="block text-xs text-muted-foreground md:hidden">{row.address}</span>
                  </td>
                  {row.cells.map((cell, columnIndex) => {
                    const key = cellKey(period, row.id, cell.category)
                    const title = monthlyCellTitle(row, cell)
                    const text = drafts[key]
                    const label = `${serviceLabels[cell.category]} · ${row.folder} · ${row.tenant}`
                    return (
                      <td role="cell" title={title} key={cell.category} className="relative border-b border-l p-0.5 max-md:min-w-0 max-md:border-0 max-md:p-0">
                        <label className="mb-1 block text-xs font-medium md:hidden" htmlFor={key}>{serviceLabels[cell.category]}</label>
                        <Input
                          id={key}
                          ref={input => { if (input) inputs.current.set(key, input); else inputs.current.delete(key) }}
                          aria-label={label}
                          aria-description={title}
                          className={`h-8 min-w-24 scroll-ml-72 scroll-mr-3 scroll-mt-10 scroll-mb-3 rounded-sm border-transparent px-1 text-right tabular-nums max-md:h-11 max-md:min-w-0 max-md:border-input max-md:px-2 max-md:text-base ${cell.updated ? "pr-7 max-md:pr-12 text-green-700 dark:text-green-400" : cell.configured ? "text-muted-foreground" : "bg-muted dark:bg-muted"}`}
                          value={text === null && cell.previous !== undefined ? money.format(cell.previous) : text ?? (cell.configured ? money.format(cell.amount) : "")}
                          placeholder={cell.ambiguous ? "Revisar" : undefined}
                          disabled={row.locked || cell.ambiguous}
                          tabIndex={cell.configured ? 0 : -1}
                          inputMode="decimal"
                          enterKeyHint="done"
                          onFocus={event => {
                            event.currentTarget.select()
                            if (window.matchMedia("(width >= 48rem)").matches) {
                              event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" })
                            }
                          }}
                          onMouseUp={event => { if (event.detail === 1) event.currentTarget.select() }}
                          onChange={event => writeDraft(row.id, cell.category, event.target.value)}
                          onBlur={() => commit(row, cell)}
                          onKeyDown={event => navigate(event, row, cell, rowIndex, columnIndex)}
                          onPaste={event => paste(event, rowIndex, columnIndex)}
                        />
                        {cell.updated && !row.locked ? (
                          <button type="button" tabIndex={-1} className="absolute inset-y-0 right-1 px-1 text-muted-foreground hover:text-foreground max-md:inset-y-auto max-md:right-0 max-md:bottom-0 max-md:size-11" aria-label={`Restaurar importe anterior · ${label}`} title="Restaurar importe anterior" onClick={() => {
                            writeDraft(row.id, cell.category, null)
                            commit(row, cell)
                          }}>↶</button>
                        ) : null}
                      </td>
                    )
                  })}
                </tr>
              ))}
              {rows.length === 0 ? <tr role="row"><td role="cell" colSpan={9} className="p-4 text-center text-muted-foreground max-md:block max-md:rounded-md max-md:border max-md:bg-card">{loaded ? "Sin contratos para mostrar" : error ? "No se pudo cargar la planilla" : "Cargando contratos…"}</td></tr> : null}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}
