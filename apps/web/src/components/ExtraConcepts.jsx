import { roundSettlementAmount } from "@/lib/settlementMoney"
import { normalizeText, parseSupplyPercentage, serviceCategory, serviceLabels, supplies } from "@/lib/monthlyServices"
import { validateConceptSchedule } from "@/lib/regularConcepts"
import {
  ArrowLeft,
  Plus,
  CalendarDays,
  ChevronDown,
  Save,
  Trash2,
} from "lucide-react"
import { useId, useState } from "react"
import { useTranslation } from "react-i18next"

import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

const months = [
  "Ene",
  "Feb",
  "Mar",
  "Abr",
  "May",
  "Jun",
  "Jul",
  "Ago",
  "Sept",
  "Oct",
  "Nov",
  "Dic",
]

function ExtraConcepts({
  contractEnd,
  concepts,
  supplyNumbers,
  supplyPercentages,
  onAddToAccount,
  onConceptsChange,
  onRemoveFromAccount,
}) {
  const { t } = useTranslation()
  const currentDate = new Intl.DateTimeFormat("es-AR").format(new Date())
  const [localConcepts, setLocalConcepts] = useState([])
  const [date, setDate] = useState(currentDate)
  const [description, setDescription] = useState("")
  const [amount, setAmount] = useState("")
  const [tenantEffect, setTenantEffect] = useState("none")
  const [ownerEffect, setOwnerEffect] = useState("none")
  const [error, setError] = useState("")
  const [selectedConcept, setSelectedConcept] = useState(null)
  const [isNewRegularConceptOpen, setIsNewRegularConceptOpen] = useState(false)
  const visibleConcepts = concepts ?? localConcepts
  const setConcepts = onConceptsChange ?? setLocalConcepts

  function handleConfirm() {
    const cleanDescription = description.trim()
    const numericAmount = roundSettlementAmount(Number(amount))

    if (!cleanDescription) {
      setError(t("extraConcepts.validation.descriptionRequired"))
      return
    }

    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setError(t("extraConcepts.validation.amountRequired"))
      return
    }

    const scheduleError = validateConceptSchedule({ startDate: date })
    if (scheduleError) { setError(scheduleError); return }
    if (tenantEffect !== "none" || ownerEffect !== "none") {
      onAddToAccount?.({
        apply: true,
        description: cleanDescription,
        dueDate: date,
        edit: tenantEffect === "none" ? 0 : tenantEffect === "discountPayment" ? -numericAmount : numericAmount,
        ownerAmount: ownerEffect === "none" ? 0 : ownerEffect === "discountOwner" ? -numericAmount : numericAmount,
        penalty: "$ 0,00",
      })
    }

    setAmount("")
    setDescription("")
    setError("")
    setTenantEffect("none")
    setOwnerEffect("none")
  }

  async function removeConcept(index) {
    const conceptToRemove = visibleConcepts[index]

    try {
      await setConcepts(visibleConcepts.filter((_, conceptIndex) => conceptIndex !== index))
    } catch {
      setError(t("extraConcepts.regularModal.saveError"))
      return
    }
    onRemoveFromAccount?.(
      conceptToRemove?.accountDescription ?? conceptToRemove?.detail,
    )
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(520px,1.1fr)]">
      <Card className="min-w-0 self-start overflow-visible">
        <CardHeader className="flex flex-wrap items-center justify-between gap-3 border-b">
          <CardTitle>{t("extraConcepts.regularList.title")}</CardTitle>
          <Button
            className="h-auto min-h-11 w-full max-w-full gap-2 px-4 py-2 text-sm font-semibold whitespace-normal shadow-sm hover:bg-primary/90 sm:w-auto"
            onClick={() => setIsNewRegularConceptOpen(true)}
          >
            <Plus className="size-5" />
            {t("extraConcepts.regular.add")}
          </Button>
        </CardHeader>
        <CardContent className="min-w-0">
          <ul className="divide-y divide-border">
            {visibleConcepts.map((concept, index) => {
              const selected = concept.selectedMonths
              const allMonths = !Array.isArray(selected) || months.every((_, i) => selected.includes(i + 1))
              return (
                <li
                  key={concept.id ?? `${concept.detail}-${index}`}
                  className="flex flex-wrap items-center gap-x-4 gap-y-2 py-4 first:pt-0 last:pb-0"
                >
                  <div className="flex min-w-0 flex-[1_1_13rem] items-center gap-2">
                    <Button
                      type="button"
                      aria-label={`${t("actions.delete")} ${concept.detail}`}
                      className="shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      onClick={() => removeConcept(index)}
                      size="icon-sm"
                      variant="ghost"
                    >
                      <Trash2 />
                    </Button>
                    <div className="min-w-0 flex-1 space-y-1 [overflow-wrap:anywhere]">
                      <button
                        type="button"
                        className="block max-w-full cursor-pointer text-left text-sm font-semibold leading-snug text-primary underline-offset-4 hover:underline focus-visible:outline-ring"
                        onClick={() => setSelectedConcept(concept)}
                      >
                        {concept.detail}
                      </button>
                      <div className="space-y-0.5 text-xs leading-relaxed text-muted-foreground">
                        {concept.startDate && <p>{concept.startDate} — {concept.endDate || t("extraConcepts.regularList.noEnd")}</p>}
                        <p>{allMonths
                          ? t("extraConcepts.regularList.allMonths")
                          : selected.map(month => months[month - 1]).join(", ") || t("extraConcepts.regularList.noMonths")}</p>
                      </div>
                      {concept.importError && <p className="text-xs text-destructive">No se aplica: {concept.importError}</p>}
                    </div>
                  </div>
                  <span className="ml-auto min-w-0 text-right text-sm font-semibold tabular-nums [overflow-wrap:anywhere]">
                    {Number.isFinite(concept.numericAmount) ? formatCurrency(Math.abs(concept.numericAmount)) : concept.amount}
                  </span>
                </li>
              )
            })}
          </ul>
        </CardContent>
      </Card>

      <Card className="self-start">
        <CardHeader>
          <CardTitle>{t("extraConcepts.single.title")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-[160px_1fr_140px] md:items-end">
            <Field
              label={t("extraConcepts.single.date")}
              onChange={(event) => setDate(event.target.value)}
              value={date}
            />
            <Field
              label={t("extraConcepts.single.description")}
              onChange={(event) => setDescription(event.target.value)}
              value={description}
            />
            <Field
              inputMode="numeric"
              label={t("extraConcepts.single.amount")}
              min="0"
              onChange={(event) => setAmount(event.target.value)}
              step="1"
              type="number"
              value={amount}
            />
          </div>

          <EffectPanel title={t("extraConcepts.tenant.title")}>
            <RadioOption
              checked={tenantEffect === "none"}
              label={t("extraConcepts.effects.noEffect")}
              name="tenant-effect"
              onChange={() => setTenantEffect("none")}
            />
            <RadioOption
              checked={tenantEffect === "addToPayment"}
              label={t("extraConcepts.effects.addToPayment")}
              name="tenant-effect"
              onChange={() => setTenantEffect("addToPayment")}
            />
            <RadioOption
              checked={tenantEffect === "discountPayment"}
              label={t("extraConcepts.effects.discountPayment")}
              name="tenant-effect"
              onChange={() => setTenantEffect("discountPayment")}
            />
          </EffectPanel>

          <EffectPanel title={t("extraConcepts.owner.title")}>
            <RadioOption checked={ownerEffect === "none"} onChange={() => setOwnerEffect("none")} label={t("extraConcepts.effects.noEffect")} name="owner-effect" />
            <RadioOption checked={ownerEffect === "addToOwner"} onChange={() => setOwnerEffect("addToOwner")} label={t("extraConcepts.effects.addToOwner")} name="owner-effect" />
            <RadioOption checked={ownerEffect === "discountOwner"} onChange={() => setOwnerEffect("discountOwner")} label={t("extraConcepts.effects.discountOwner")} name="owner-effect" />
          </EffectPanel>

          {error ? <p className="text-sm text-destructive">{error}</p> : null}

          <Button className="ml-auto flex" onClick={handleConfirm}>
            <Save />
            {t("extraConcepts.single.confirm")}
          </Button>
        </CardContent>
      </Card>

      {selectedConcept || isNewRegularConceptOpen ? (
        <RegularConceptModal
          contractEnd={contractEnd}
          concept={selectedConcept}
          supplyNumbers={supplyNumbers}
          supplyPercentages={supplyPercentages}
          onClose={() => {
            setSelectedConcept(null)
            setIsNewRegularConceptOpen(false)
          }}
          onSave={(updated, changes) => setConcepts(selectedConcept
            ? visibleConcepts.map(item => item === selectedConcept ? updated : item)
            : [...visibleConcepts, updated], changes)}
          onDelete={() => {
            const index = visibleConcepts.indexOf(selectedConcept)
            if (index >= 0) removeConcept(index)
            setSelectedConcept(null)
          }}
        />
      ) : null}
    </div>
  )
}

function ConceptNameInput({ value, onChange }) {
  const { t } = useTranslation()
  const id = useId()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const query = normalizeText(value.trim())
  const options = Object.values(serviceLabels).filter(label => normalizeText(label).includes(query))
  const custom = query && !options.some(label => normalizeText(label) === query)
  if (custom) options.push(value.trim())

  function close() {
    setOpen(false)
    setActive(-1)
  }

  function select(label) {
    onChange(label)
    close()
  }

  function navigate(event) {
    if (event.key === "Escape") close()
    if (event.key === "Enter" && open && active >= 0) {
      event.preventDefault()
      select(options[active])
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return
    event.preventDefault()
    setOpen(true)
    const next = event.key === "ArrowDown" ? (active + 1) % options.length
      : active <= 0 ? options.length - 1 : active - 1
    setActive(next)
    requestAnimationFrame(() => document.getElementById(`${id}-${next}`)?.scrollIntoView({ block: "nearest" }))
  }

  return (
    <div className="relative">
      <Input
        role="combobox"
        aria-label={t("extraConcepts.regularModal.concept")}
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined}
        autoComplete="off"
        className="pr-8"
        value={value}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={close}
        onKeyDown={navigate}
        onChange={event => {
          onChange(event.target.value)
          setActive(-1)
          setOpen(true)
        }}
      />
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-2 top-2 size-4 text-muted-foreground" />
      {open && (
        <ul id={id} role="listbox" className="absolute z-10 mt-1 max-h-64 w-full overflow-auto rounded-md border bg-popover p-1 text-sm text-popover-foreground shadow-md">
          {options.map((label, index) => (
            <li key={label} id={`${id}-${index}`} role="option" aria-selected={index === active}
              className="cursor-pointer rounded-sm px-2 py-1.5 break-words hover:bg-accent hover:text-accent-foreground aria-selected:bg-accent aria-selected:text-accent-foreground"
              onMouseDown={event => event.preventDefault()}
              onClick={() => select(label)}>
              {custom && index === options.length - 1 ? t("extraConcepts.regularModal.useName", { name: label }) : label}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function RegularConceptModal({ concept, contractEnd, supplyNumbers = {}, supplyPercentages = {}, onClose, onDelete, onSave }) {
  const { t } = useTranslation()
  const isEditing = Boolean(concept)
  const [category, setCategory] = useState(concept?.serviceCategory === null ? "none" : concept?.serviceCategory ?? "")
  const [conceptName, setConceptName] = useState(concept?.detail ?? "")
  const [conceptAmount, setConceptAmount] = useState(concept?.numericAmount !== undefined ? String(roundSettlementAmount(Math.abs(concept.numericAmount))) : concept?.amount ?? "")
  const [tenantEffect, setTenantEffect] = useState(concept?.tenantEffect ?? (concept?.numericAmount < 0 ? "discountPayment" : "addToPayment"))
  const [ownerEffect, setOwnerEffect] = useState(concept?.ownerEffect ?? (concept?.numericAmount < 0 ? "discountOwner" : "addToOwner"))
  const [startDate, setStartDate] = useState(() => {
    const date = new Date()
    if (!isEditing) date.setDate(1)
    return concept?.startDate ?? new Intl.DateTimeFormat("es-AR").format(date)
  })
  const [endDate, setEndDate] = useState((isEditing ? concept.endDate : contractEnd) ?? "")
  const [monthMode, setMonthMode] = useState(concept?.selectedMonths?.length < 12 ? "custom" : "all")
  const [selectedMonths, setSelectedMonths] = useState(concept?.selectedMonths ? concept.selectedMonths.map(month => months[month - 1]) : months)
  const [error, setError] = useState("")

  const [saving, setSaving] = useState(false)
  const [drafts, setDrafts] = useState({})
  const service = serviceCategory({ detail: conceptName, serviceCategory: category === "none" ? null : category || undefined })
  const hasSupply = supplies.includes(service)
  const initialNumber = supplyNumbers[service] ?? ""
  const initialPercentage = supplyPercentages[service] ?? 100
  const number = drafts[service]?.number ?? initialNumber
  const percentage = drafts[service]?.percentage ?? initialPercentage

  function editSupply(key, value) {
    setDrafts(current => ({ ...current, [service]: { ...current[service], [key]: value } }))
  }

  function toggleMonth(month) {
    setSelectedMonths((currentMonths) => {
      const nextMonths = currentMonths.includes(month)
        ? currentMonths.filter((currentMonth) => currentMonth !== month)
        : [...currentMonths, month]

      setMonthMode(nextMonths.length === months.length ? "all" : "custom")

      return nextMonths
    })
  }

  function selectAllMonths() {
    setMonthMode("all")
    setSelectedMonths(months)
  }

  async function handleSave() {
    const cleanConceptName = conceptName.trim()
    const numericAmount = roundSettlementAmount(getNumericAmount(conceptAmount))

    if (!cleanConceptName) {
      setError(t("extraConcepts.validation.descriptionRequired"))
      return
    }

    if (!Number.isFinite(numericAmount) || numericAmount < 0) {
      setError(t("extraConcepts.validation.amountRequired"))
      return
    }

    const scheduleError = validateConceptSchedule({ startDate, endDate })
    if (scheduleError) { setError(scheduleError); return }
    const changes = {}
    if (hasSupply) {
      const value = parseSupplyPercentage(percentage)
      if (!Number.isFinite(value)) {
        setError(t("contractRecord.invalidPercentage"))
        return
      }
      if (value !== initialPercentage) {
        const message = t("contractRecord.confirmPercentage") + "\n" +
          t(`contractRecord.fields.supply.${service}`) + " " + initialPercentage + "% → " + value + "%"
        if (!window.confirm(message)) return
        changes.supplyPercentages = { [service]: value }
      }
      if (number.trim() !== initialNumber) changes.supplyNumbers = { [service]: number.trim() }
    }
    setSaving(true)
    try {
      await onSave({
        ...concept,
        id: concept?.id ?? `regular:${crypto.getRandomValues(new Uint32Array(4)).join("-")}`,
        serviceCategory: category === "none" ? null : category || undefined,
        importError: undefined,
        amount: formatCurrency(numericAmount),
        detail: cleanConceptName,
        numericAmount,
        tenantEffect,
        ownerEffect,
        startDate,
        endDate,
        selectedMonths: selectedMonths.map(month => months.indexOf(month) + 1),
      }, changes)
      onClose()
    } catch {
      setSaving(false)
      setError(t("extraConcepts.regularModal.saveError"))
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-background/80 p-6 backdrop-blur-sm">
      <Card className="max-h-[90vh] w-full max-w-4xl overflow-auto shadow-lg">
        <CardHeader className="border-b">
          <div className="flex items-center justify-between gap-4">
            <CardTitle>{t("extraConcepts.regularModal.windowTitle")}</CardTitle>
            <Button disabled={saving} onClick={onClose} size="sm" variant="ghost">
              {t("actions.close")}
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-6 pt-6">
          <h2 className="text-2xl font-semibold text-primary">
            {t("extraConcepts.regular.title")}
          </h2>

          <div className="grid max-w-lg gap-4">
            <Field label={t("extraConcepts.regularModal.concept")}>
              <ConceptNameInput value={conceptName} onChange={setConceptName} />
            </Field>

            {isEditing && (
              <Field label="Categoría de servicio">
                <select className="h-9 w-full rounded-md border border-input bg-background px-2" value={category} onChange={event => setCategory(event.target.value)}>
                  <option value="">Automática{serviceCategory({ detail: conceptName }) ? ` · ${serviceLabels[serviceCategory({ detail: conceptName })]}` : ""}</option>
                  <option value="none">Sin categoría</option>
                  {Object.entries(serviceLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </select>
              </Field>
            )}
            {hasSupply && (
              <div className="grid gap-3 rounded-md border bg-muted/30 p-3 sm:grid-cols-2">
                <Field label={t(`contractRecord.fields.supply.${service}`)}>
                  <Input
                    aria-label={t(`contractRecord.fields.supply.${service}`)}
                    inputMode="numeric"
                    value={number}
                    onChange={event => editSupply("number", event.target.value)}
                  />
                </Field>
                <Field label={t("contractRecord.fields.percentage")}>
                  <Input
                    aria-label={t("contractRecord.fields.percentage")}
                    inputMode="decimal"
                    value={percentage}
                    onChange={event => editSupply("percentage", event.target.value)}
                  />
                </Field>
              </div>
            )}
            <Field label={t("extraConcepts.regularModal.amount")}>
              <Input
                inputMode="numeric"
                onChange={(event) =>
                  setConceptAmount(formatMoneyInput(event.target.value))
                }
                value={conceptAmount}
              />
            </Field>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <EffectPanel title={t("extraConcepts.tenant.title")}>
              <RadioOption
                checked={tenantEffect === "none"}
                label={t("extraConcepts.effects.noEffect")}
                name="regular-tenant-effect"
                onChange={() => setTenantEffect("none")}
              />
              <RadioOption
                checked={tenantEffect === "addToPayment"}
                label={t("extraConcepts.effects.addToPayment")}
                name="regular-tenant-effect"
                onChange={() => setTenantEffect("addToPayment")}
              />
              <RadioOption
                checked={tenantEffect === "discountPayment"}
                label={t("extraConcepts.effects.discountPayment")}
                name="regular-tenant-effect"
                onChange={() => setTenantEffect("discountPayment")}
              />
            </EffectPanel>

            <EffectPanel title={t("extraConcepts.owner.title")}>
              <RadioOption
                checked={ownerEffect === "none"}
                label={t("extraConcepts.effects.noEffect")}
                name="regular-owner-effect"
                onChange={() => setOwnerEffect("none")}
              />
              <RadioOption
                checked={ownerEffect === "addToOwner"}
                label={t("extraConcepts.effects.addToOwner")}
                name="regular-owner-effect"
                onChange={() => setOwnerEffect("addToOwner")}
              />
              <RadioOption
                checked={ownerEffect === "discountOwner"}
                label={t("extraConcepts.effects.discountOwner")}
                name="regular-owner-effect"
                onChange={() => setOwnerEffect("discountOwner")}
              />
            </EffectPanel>
          </div>

          <fieldset className="rounded-md border p-4">
            <legend className="px-1 text-sm font-semibold">
              {t("extraConcepts.regularModal.applicationPeriod")}
            </legend>
            <div className="space-y-5">
              <div className="grid gap-3 md:grid-cols-[180px_180px]">
                <DatePickerField
                  label={t("extraConcepts.regularModal.startDate")}
                  onChange={setStartDate}
                  value={startDate}
                />
                <Field label={t("extraConcepts.regularModal.endDate")}>
                  <Input
                    onChange={(event) => setEndDate(event.target.value)}
                    value={endDate}
                  />
                </Field>
              </div>

              <div className="flex flex-wrap items-start gap-5">
                <RadioOption
                  checked={monthMode === "all"}
                  label={t("extraConcepts.owner.all")}
                  name="month-mode"
                  onChange={selectAllMonths}
                />
                <div className="grid flex-1 grid-cols-6 gap-4 md:grid-cols-12">
                  {months.map((month) => (
                    <label
                      className="flex flex-col items-center gap-2 text-xs"
                      key={month}
                    >
                      <span>{month}</span>
                      <input
                        checked={selectedMonths.includes(month)}
                        onChange={() => toggleMonth(month)}
                        type="checkbox"
                      />
                    </label>
                  ))}
                </div>
              </div>
            </div>
          </fieldset>

          {error ? <p className="text-sm text-destructive">{error}</p> : null}

          <div className="flex justify-end gap-2 border-t pt-4">
            {isEditing ? (
              <Button disabled={saving} onClick={onDelete} variant="outline">
                <Trash2 />
                {t("actions.delete")}
              </Button>
            ) : null}
            <Button disabled={saving} onClick={handleSave}>
              <Save />
              {isEditing
                ? t("extraConcepts.regularModal.saveAndExit")
                : t("extraConcepts.regularModal.loadConcept")}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

function Field({ defaultValue, label, ...props }) {
  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      {"children" in props ? props.children : <Input defaultValue={defaultValue} {...props} />}
    </div>
  )
}

function EffectPanel({ children, title }) {
  return (
    <fieldset className="rounded-md border p-4">
      <legend className="px-1 text-sm font-semibold">{title}</legend>
      <div className="grid gap-3 md:grid-cols-3">{children}</div>
    </fieldset>
  )
}

function RadioOption({ checked, defaultChecked = false, label, name, onChange }) {
  const controlProps =
    checked === undefined ? { defaultChecked } : { checked, onChange }

  return (
    <label className="flex items-center gap-2 text-sm">
      <input
        name={name}
        type="radio"
        {...controlProps}
      />
      {label}
    </label>
  )
}

function DatePickerField({ label, onChange, value }) {
  const { t } = useTranslation()
  const selectedDate = parseDateValue(value) ?? new Date()
  const [isOpen, setIsOpen] = useState(false)
  const [visibleMonth, setVisibleMonth] = useState(
    new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1),
  )

  function selectDate(date) {
    onChange(formatDateValue(date))
    setVisibleMonth(new Date(date.getFullYear(), date.getMonth(), 1))
    setIsOpen(false)
  }

  function moveMonth(amount) {
    setVisibleMonth(
      (currentMonth) =>
        new Date(currentMonth.getFullYear(), currentMonth.getMonth() + amount, 1),
    )
  }

  return (
    <div className="relative space-y-1">
      <Label>{label}</Label>
      <div className="flex">
        <Input
          className="border-primary/30 bg-primary/10"
          onChange={(event) => onChange(event.target.value)}
          value={value}
        />
        <Button
          aria-label={t("contractRecord.calendar.open")}
          className="border-l-0"
          onClick={() => setIsOpen((currentValue) => !currentValue)}
          size="icon"
          type="button"
          variant="outline"
        >
          <CalendarDays />
        </Button>
      </div>

      {isOpen ? (
        <div className="absolute left-0 top-full z-50 mt-2 w-72 border bg-popover p-3 text-popover-foreground shadow-lg">
          <div className="mb-3 flex items-center justify-between">
            <Button
              aria-label={t("contractRecord.calendar.previousMonth")}
              onClick={() => moveMonth(-1)}
              size="icon-sm"
              type="button"
              variant="ghost"
            >
              <ArrowLeft />
            </Button>
            <div className="text-sm font-semibold capitalize">
              {visibleMonth.toLocaleDateString("es-AR", {
                month: "long",
                year: "numeric",
              })}
            </div>
            <Button
              aria-label={t("contractRecord.calendar.nextMonth")}
              onClick={() => moveMonth(1)}
              size="icon-sm"
              type="button"
              variant="ghost"
            >
              <ArrowLeft className="rotate-180" />
            </Button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-xs font-medium text-muted-foreground">
            {["do", "lu", "ma", "mi", "ju", "vi", "sa"].map((dayName) => (
              <span key={dayName}>{dayName}</span>
            ))}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {getCalendarDays(visibleMonth).map((date) => {
              const isCurrentMonth = date.getMonth() === visibleMonth.getMonth()
              const isSelected = isSameDay(date, selectedDate)

              return (
                <button
                  className={[
                    "h-8 text-sm transition-colors hover:bg-muted",
                    isCurrentMonth ? "text-foreground" : "text-muted-foreground/50",
                    isSelected
                      ? "bg-primary text-primary-foreground hover:bg-primary"
                      : "",
                  ].join(" ")}
                  key={date.toISOString()}
                  onClick={() => selectDate(date)}
                  type="button"
                >
                  {date.getDate()}
                </button>
              )
            })}
          </div>

          <div className="mt-3 flex justify-center border-t pt-3">
            <Button onClick={() => selectDate(new Date())} size="sm" type="button">
              {t("contractRecord.calendar.today")}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  )
}

function getNumericAmount(value) {
  const normalizedValue = String(value)
    .replaceAll("$", "")
    .replaceAll(" ", "")
    .replaceAll(".", "")
    .replace(",", ".")

  return Number(normalizedValue) || 0
}

function formatMoneyInput(value) {
  const digits = String(value ?? "").split(",")[0].replace(/\D/g, "")

  if (!digits) {
    return ""
  }

  return formatCurrency(getNumericAmount(value))
}

function formatCurrency(value) {
  return new Intl.NumberFormat("es-AR", {
    currency: "ARS",
    maximumFractionDigits: 0,
    minimumFractionDigits: 0,
    style: "currency",
  }).format(Number(value || 0))
}

function parseDateValue(value) {
  const [day, month, year] = String(value).split("/").map(Number)
  const date = new Date(year, month - 1, day)

  return Number.isNaN(date.getTime()) ? null : date
}

function formatDateValue(date) {
  return new Intl.DateTimeFormat("es-AR").format(date)
}

function getCalendarDays(monthDate) {
  const year = monthDate.getFullYear()
  const month = monthDate.getMonth()
  const firstDay = new Date(year, month, 1)
  const startDate = new Date(firstDay)
  const days = []

  startDate.setDate(firstDay.getDate() - firstDay.getDay())

  for (let dayIndex = 0; dayIndex < 42; dayIndex += 1) {
    const date = new Date(startDate)

    date.setDate(startDate.getDate() + dayIndex)
    days.push(date)
  }

  return days
}

function isSameDay(firstDate, secondDate) {
  return (
    firstDate.getDate() === secondDate.getDate() &&
    firstDate.getMonth() === secondDate.getMonth() &&
    firstDate.getFullYear() === secondDate.getFullYear()
  )
}

export { ExtraConcepts }
