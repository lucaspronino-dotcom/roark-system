import { personFields, tenantFields, tenantPanelChanges } from "@/lib/contractPeople"
import { ContractStatusBadge } from "@/components/ContractStatusBadge"
import { contractPeriodRows, getPeriodRows } from "@/lib/contractPeriods"
import { supplies, parseSupplyPercentage } from "@/lib/monthlyServices"
import { ownerDetails } from "@/lib/contractOwner"
import { getOwner } from "@/services/ownersService"
import { adjustedRents, rentalToday } from "@/lib/rentAdjustment"
import { normalizeAdministrationStart } from "@/lib/legacyMigration"
import {
  ArrowLeft,
  CalendarDays,
  Home,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  User,
} from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

import { resolvePeriodPreferences } from "@/lib/periodPreferences"

import { calculateEndDate, contractProgress, isProgressInactive } from "@/lib/contractDates"

import { Button } from "@/components/ui/button"
import { NewPropertyModal } from "@/components/NewPropertyModal"
import { NewTenantModal } from "@/components/NewTenantModal"
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  createContract,
  getRentIndices,
  deleteContract,
  updateContract,
} from "@/services/contractsService"
import { getProperties, updateProperty } from "@/services/propertiesService"
import { getTenants } from "@/services/tenantsService"

const tabKeys = [
  "contractRecord.tabs.mainData",
  "contractRecord.tabs.owners",
  "contractRecord.tabs.tenantAndGuarantors",
]

const periodKeys = [
  "contractRecord.periods.first",
  "contractRecord.periods.second",
  "contractRecord.periods.third",
  "contractRecord.periods.fourth",
  "contractRecord.periods.fifth",
  "contractRecord.periods.sixth",
]

function ContractRecord({ contract, onBack, onSaved }) {
  const { t } = useTranslation()
  const contractSettings = getContractSettings(contract)
  const today = formatDateValue(new Date())
  const initialStartDate = contract.startDate || today
  const initialInstallments = contractSettings.periods.installments
  const initialAdjustmentInterval = contractSettings.periods.adjustmentInterval
  const initialAdjustmentType = contractSettings.periods.adjustmentType
  const initialPeriodValues = contractPeriodRows(contractSettings.periods)
  const initialSurchargeSettings = contractSettings.surcharges
  const initialTerminationDate = contractSettings.termination.date ?? ""
  const initialAdministrationStart = contractSettings.periods.pendingFrom ?? ""
  const [administrationStart, setAdministrationStart] = useState(initialAdministrationStart)
  const initialPercentages = contract.settings?.supplyPercentages ?? {}
  const [percentageInputs, setPercentageInputs] = useState(initialPercentages)
  const supplyPercentages = Object.fromEntries(supplies.map(key =>
    [key, parseSupplyPercentage(percentageInputs[key] ?? 100)]
  ))
  const changedSupplies = supplies.filter(key => supplyPercentages[key] !== (initialPercentages[key] ?? 100))
  const [taxNumberDrafts, setTaxNumberDrafts] = useState({})
  const [supplyDrafts, setSupplyDrafts] = useState({})
  const initiallyReviewed = contract.settings?.legacy?.reconciliationRequired !== true
  const [legacyReviewed, setLegacyReviewed] = useState(initiallyReviewed)
  const [activeTab, setActiveTab] = useState("mainData")
  const [form, setForm] = useState(() => ({
    folder: contract.folder ?? "",
    startDate: initialStartDate,
    endDate: contract.end || calculateEndDate(initialStartDate, initialInstallments),
    status: contract.status === "Vencido" ? "EXPIRED" : "ACTIVE",
    propertyId: contract.propertyId ?? "",
    tenantId: contract.tenantId ?? "",
    ownerId: contract.ownerId ?? "",
  }))
  const [installments, setInstallments] = useState(initialInstallments)
  const [adjustmentInterval, setAdjustmentInterval] = useState(() =>
    initialAdjustmentInterval,
  )
  const [adjustmentType, setAdjustmentType] = useState(() =>
    initialAdjustmentType,
  )
  const [enteredPeriods, setPeriodValues] = useState(initialPeriodValues)
  const [adjustmentDate, setAdjustmentDate] = useState(rentalToday)
  const [series, setSeries] = useState(null)
  const indexed = adjustmentType === "IPC" || adjustmentType === "ICL"
  useEffect(() => {
    if (!indexed) return
    let active = true
    const checkDate = () => setAdjustmentDate(rentalToday())
    const timer = window.setInterval(checkDate, 60000)
    window.addEventListener("focus", checkDate)
    checkDate()
    const refresh = () => getRentIndices(adjustmentType).then(
      values => { if (active) setSeries({ type: adjustmentType, values }) },
      () => { if (active) setSeries(previous => ({ type: adjustmentType, error: true, values: previous?.type === adjustmentType ? previous.values : undefined })) },
    )
    refresh()
    const retry = window.setInterval(refresh, 3600000)
    return () => {
      active = false
      window.clearInterval(timer)
      window.clearInterval(retry)
      window.removeEventListener("focus", checkDate)
    }
  }, [indexed, adjustmentType, adjustmentDate])
  const [surchargeSettings, setSurchargeSettings] = useState(
    initialSurchargeSettings,
  )
  const [properties, setProperties] = useState([])
  const [loadedOwner, setLoadedOwner] = useState(null)
  const [savedOwnerPanel, setSavedOwnerPanel] = useState(contract.settings?.ownerPanel ?? {})
  const [savedTenantPanel, setSavedTenantPanel] = useState(contract.settings?.tenantPanel ?? {})
  const [savedFolder, setSavedFolder] = useState(contract.folder ?? "")
  const [ownerEdits, setOwnerEdits] = useState({})
  const [peopleDraft, setPeopleDraft] = useState(null)
  const [savingPanel, setSavingPanel] = useState(false)
  const [panelNotice, setPanelNotice] = useState(null)
  const [ownerDraft, setOwnerDraft] = useState(null)
  const owner = loadedOwner?.id === form.ownerId ? loadedOwner : null
  const { values: ownerValues, changes: ownerChanges } = ownerDetails(owner, ownerDraft)

  const [tenants, setTenants] = useState([])
  const [terminationDate, setTerminationDate] = useState(initialTerminationDate)
  const [message, setMessage] = useState("")
  const [error, setError] = useState("")
  const [isSavingAndExiting, setIsSavingAndExiting] = useState(false)
  const [savedContractSummary, setSavedContractSummary] = useState(null)
  const [isUnsavedChangesOpen, setIsUnsavedChangesOpen] = useState(false)
  const [isNewPropertyOpen, setIsNewPropertyOpen] = useState(false)
  const [isNewTenantOpen, setIsNewTenantOpen] = useState(false)
  const [pendingDelete, setPendingDelete] = useState(false)
  const [isRenewConfirmationOpen, setIsRenewConfirmationOpen] = useState(false)
  const [isPastPeriodsConfirmationOpen, setIsPastPeriodsConfirmationOpen] =
    useState(false)
  const selectedProperty = properties.find((property) => property.id === form.propertyId)
  const initialTaxNumber = selectedProperty
    ? selectedProperty.propertyTaxNumber ?? ""
    : form.propertyId === contract.propertyId ? contract.propertyTaxNumber ?? "" : ""
  const taxNumber = taxNumberDrafts[form.propertyId] ?? initialTaxNumber
  const taxNumberChanged = taxNumber.trim() !== initialTaxNumber
  const initialSupplies = selectedProperty?.supplyNumbers ??
    (form.propertyId === contract.propertyId ? contract.supplyNumbers ?? contract.settings?.supplyNumbers : null) ?? {}
  const supplyNumbers = { ...initialSupplies, ...supplyDrafts[form.propertyId] }
  const supplyChanges = Object.fromEntries(supplies
    .filter(key => (supplyNumbers[key] ?? "") !== (initialSupplies[key] ?? ""))
    .map(key => [key, supplyNumbers[key]]))
  const selectedTenant = tenants.find((tenant) => tenant.id === form.tenantId)
  const propertyDisplayValue = selectedProperty?.address ?? contract.address ?? ""
  const tenantDisplayValue = selectedTenant
    ? formatPersonName(selectedTenant.person)
    : contract.tenant ?? ""
  const relation = selectedProperty?.owners?.find(entry => entry.ownerId === form.ownerId)
  const ownerPanel = {
    description: "", participation: relation?.participation ?? 100,
    administration: relation?.administration ?? 5, administrationMode: "percent",
    ...savedOwnerPanel, ...ownerEdits,
  }
  const people = peopleDraft?.id === form.tenantId ? peopleDraft : {
    id: form.tenantId,
    tenants: [tenantFields(selectedTenant), ...(savedTenantPanel.additional ?? [])],
    guarantors: savedTenantPanel.guarantors?.length ? savedTenantPanel.guarantors : [{}],
  }
  const periodRows = getPeriodRows(Number(installments), Number(adjustmentInterval))
  const currentSeries = series?.type === adjustmentType ? series : null
  const periodValues = adjustedRents(
    enteredPeriods, periodRows, form.startDate, adjustmentType, currentSeries?.values, adjustmentDate,
  )
  const awaitingAdjustment = indexed && !currentSeries && Boolean(enteredPeriods[0]?.rent) &&
    periodRows.some((_, i) => i > 0 && !periodValues[i]?.pendingUntil && !enteredPeriods[i]?.manual &&
      (!enteredPeriods[i]?.rent || enteredPeriods[i]?.adjustment))
  const initialSnapshot = useMemo(
    () =>
      getContractRecordSnapshot({
        adjustmentInterval: initialAdjustmentInterval,
        adjustmentType: initialAdjustmentType,
        form: {
          folder: savedFolder,
          startDate: initialStartDate,
          endDate:
            contract.end || calculateEndDate(initialStartDate, initialInstallments),
          status: contract.status === "Vencido" ? "EXPIRED" : "ACTIVE",
          propertyId: contract.propertyId ?? "",
          tenantId: contract.tenantId ?? "",
          ownerId: contract.ownerId ?? "",
        },
        installments: initialInstallments,
        periodRows: initialPeriodValues.length
          ? initialPeriodValues.map((row) => row.untilInstallment)
          : getPeriodRows(Number(initialInstallments), Number(initialAdjustmentInterval)),
        periodValues: initialPeriodValues,
        surchargeSettings: initialSurchargeSettings,
        skipPastPeriods: contractSettings.periods.skipPastPeriods,
        terminationDate: initialTerminationDate,
      }),
    [
      contract.end,
      savedFolder,
      contract.ownerId,
      contract.propertyId,
      contract.status,
      contract.tenantId,
      initialAdjustmentInterval,
      initialAdjustmentType,
      initialInstallments,
      initialPeriodValues,
      initialStartDate,
      initialSurchargeSettings,
      initialTerminationDate,
      contractSettings.periods.skipPastPeriods,
    ],
  )
  const currentSnapshot = getContractRecordSnapshot({
    adjustmentInterval,
    adjustmentType,
    form,
    installments,
    periodRows,
    periodValues,
    surchargeSettings,
    skipPastPeriods: contractSettings.periods.skipPastPeriods,
    terminationDate,
  })
  const hasUnsavedChanges = currentSnapshot !== initialSnapshot ||
    taxNumberChanged || changedSupplies.length > 0 ||
    Object.keys(ownerChanges).length > 0 || Object.keys(ownerEdits).length > 0 ||
    peopleDraft?.id === form.tenantId ||
    Object.keys(supplyChanges).length > 0 ||
    administrationStart !== initialAdministrationStart || legacyReviewed !== initiallyReviewed

  useEffect(() => {
    if (!form.ownerId) return
    let active = true
    getOwner(form.ownerId).then(
      result => { if (active) setLoadedOwner(result) },
      error => { if (active) setError(error.message) },
    )
    return () => { active = false }
  }, [form.ownerId])

  useEffect(() => {
    let ignore = false

    loadOptions()

    async function loadOptions() {
      try {
        const [apiProperties, apiTenants] = await Promise.all([
          getProperties(),
          getTenants(),
        ])

        if (!ignore) {
          setProperties(apiProperties)
          setTenants(apiTenants)
        }
      } catch (apiError) {
        if (!ignore) {
          setError(apiError.message)
        }
      }
    }

    return () => {
      ignore = true
    }
  }, [])

  useEffect(() => {
    saveContractRecordSetting(contract.id, "adjustmentInterval", adjustmentInterval)
  }, [adjustmentInterval, contract.id])

  useEffect(() => {
    saveContractRecordSetting(contract.id, "adjustmentType", adjustmentType)
  }, [adjustmentType, contract.id])

  useEffect(() => {
    Object.entries(surchargeSettings).forEach(([key, value]) => {
      saveContractRecordSetting(contract.id, key, value)
    })
  }, [contract.id, surchargeSettings])

  function updateField(name, value) {
    setForm((currentForm) => ({ ...currentForm, [name]: value }))
  }

  function updateStartDate(value) {
    setForm((currentForm) => ({
      ...currentForm,
      endDate: calculateEndDate(value, installments),
      startDate: value,
    }))
  }

  function updateInstallments(value) {
    setInstallments(value)
    setForm((currentForm) => ({
      ...currentForm,
      endDate: calculateEndDate(currentForm.startDate, value),
    }))
  }

  function updateAdjustmentInterval(value) {
    const numericValue = Number(value)

    if (value === "" || Number.isNaN(numericValue)) {
      setAdjustmentInterval(value)
      return
    }

    setAdjustmentInterval(String(Math.min(12, Math.max(0, numericValue))))
  }

  function updatePeriodValue(index, name, value) {
    setPeriodValues((currentValues) => {
      const nextValues = [...currentValues]
      const nextValue = name === "rent" ? formatMoneyInput(value) : value

      nextValues[index] = {
        rent: "",
        extras: "$ 0,00",
        ...nextValues[index],
        ...(name === "rent" ? { adjustment: undefined, manual: value !== null } : {}),
        [name]: nextValue,
      }

      return nextValues
    })
  }

  function selectProperty(propertyId) {
    setOwnerEdits({})
    const nextProperty = properties.find((property) => property.id === propertyId)
    const nextOwnerId =
      nextProperty?.owners.find((propertyOwner) => propertyOwner.isPrimary)?.ownerId ??
      nextProperty?.owners[0]?.ownerId ??
      form.ownerId

    setForm((currentForm) => ({
      ...currentForm,
      propertyId,
      ownerId: nextOwnerId,
      folder: nextProperty?.folder ?? currentForm.folder,
    }))
  }

  function selectTenant(tenantId) {
    setForm((currentForm) => ({ ...currentForm, tenantId }))
  }

  function updateSurchargeSetting(name, value) {
    setSurchargeSettings((currentSettings) => ({
      ...currentSettings,
      [name]: value,
    }))
  }

  function handleDelete() {
    if (!pendingDelete) {
      setPendingDelete(true)
      setMessage(t("contractRecord.messages.confirmDelete"))
      return
    }

    if (!contract.id) {
      onBack()
      return
    }

    deleteContract(contract.id)
      .then(() => {
        setMessage(t("contractRecord.messages.deleted"))
        setPendingDelete(false)
        onSaved?.()
        onBack()
      })
      .catch((apiError) => setError(apiError.message))
  }

  function handleRenew() {
    setIsRenewConfirmationOpen(true)
  }

  function handleBack() {
    if (hasUnsavedChanges) {
      setIsUnsavedChangesOpen(true)
      return
    }

    onBack()
  }

  function ownerPayload() {
    const { folder, address, ...details } = ownerPanel
    return {
      ...ownerChanges,
      ...(Object.keys(ownerEdits).length ? { ownerPanel: details } : {}),
      ...(folder !== undefined ? { propertyFolder: folder.trim(), folder: folder.trim() } : {}),
      ...(address !== undefined ? { propertyAddress: address.trim() } : {}),
    }
  }

  async function savePanel() {
    const owners = activeTab === "owners"
    if (!contract.id || form.propertyId !== contract.propertyId || form.tenantId !== contract.tenantId) {
      return handleSaveAndExit()
    }
    setPanelNotice(null)
    setSavingPanel(true)
    try {
      const payload = owners ? ownerPayload() : tenantPanelChanges(selectedTenant, peopleDraft)
      const saved = await updateContract(contract.id, payload)
      if (owners) {
        setLoadedOwner({
          ...owner,
          person: { ...owner.person, dni: ownerValues.ownerDni.trim() },
          transferAliasOrCbu: ownerValues.ownerCbu.trim(),
        })
        setOwnerDraft(null)
        setOwnerEdits({})
        setSavedOwnerPanel(saved.settings?.ownerPanel ?? {})
        setSavedFolder(saved.folder)
        setForm(current => ({ ...current, folder: saved.folder }))
        setProperties(current => current.map(property => property.id === form.propertyId
          ? { ...property, folder: saved.folder, address: saved.address } : property))
      } else {
        if (payload.tenantDetails) {
          const { rentalAddress, ...person } = payload.tenantDetails
          setTenants(current => current.map(tenant => tenant.id === form.tenantId ? {
            ...tenant, rentalAddress: rentalAddress ?? tenant.rentalAddress, person: { ...tenant.person, ...person },
          } : tenant))
        }
        setSavedTenantPanel(saved.settings?.tenantPanel ?? {})
        setPeopleDraft(null)
      }
      setPanelNotice({ success: true, text: t("contractRecord.messages.panelSaved") })
      await onSaved?.()
    } catch (apiError) {
      setPanelNotice({ success: false, text: apiError.message })
    } finally {
      setSavingPanel(false)
    }
  }

  async function handleSaveAndExit(skipPastPeriods) {
    setError("")
    setMessage("")

    if (supplies.some(key => !Number.isFinite(supplyPercentages[key]))) {
      setIsUnsavedChangesOpen(false)
      setError(t("contractRecord.invalidPercentage"))
      return
    }

    const hasPastPeriodsPreference =
      typeof contract.settings?.periods?.skipPastPeriods === "boolean"
    const shouldConfirmPastPeriods =
      skipPastPeriods === undefined && !administrationStart &&
      isBeforeCurrentMonth(form.startDate) &&
      (!contract.id || form.startDate !== initialStartDate || !hasPastPeriodsPreference)

    if (shouldConfirmPastPeriods) {
      setIsPastPeriodsConfirmationOpen(true)
      return
    }

    if (changedSupplies.length) {
      const changes = changedSupplies.map(key =>
        t(`contractRecord.fields.supply.${key}`) + " " + (initialPercentages[key] ?? 100) + "% → " + supplyPercentages[key] + "%"
      )
      if (!window.confirm([t("contractRecord.confirmPercentage"), ...changes].join("\n"))) {
        setIsUnsavedChangesOpen(false)
        return
      }
    }

    setIsSavingAndExiting(true)

    try {
      const assignedFolder = contract.id
        ? ownerEdits.folder?.trim() ?? form.folder
        : ownerEdits.folder?.trim() ?? getNextAvailableFolder(properties)
      const settings = buildContractSettings({
        adjustmentInterval,
        adjustmentType,
        installments,
        periodRows,
        periodValues,
        surchargeSettings,
        terminationDate,
        ...resolvePeriodPreferences(contractSettings.periods, skipPastPeriods),
      })
      if (administrationStart !== initialAdministrationStart || administrationStart) {
        settings.periods.skipPastPeriods = Boolean(administrationStart)
        settings.periods.pendingFrom = normalizeAdministrationStart(administrationStart)
      }
      const mergedSettings = { ...contract.settings, ...settings, supplyPercentages }
      if (contract.settings?.legacy) {
        mergedSettings.legacy = { ...contract.settings.legacy, reconciliationRequired: !legacyReviewed }
      }
      const payload = {
        ...ownerPayload(),
        ...(taxNumberChanged ? { propertyTaxNumber: taxNumber.trim() } : {}),
        ...tenantPanelChanges(selectedTenant, peopleDraft),
        ...(Object.keys(supplyChanges).length ? { supplyNumbers: supplyChanges } : {}),
        endDate: form.endDate,
        folder: assignedFolder,
        ownerId: form.ownerId,
        propertyId: form.propertyId,
        settings: mergedSettings,
        startDate: form.startDate,
        status: form.status,
        tenantId: form.tenantId,
      }
      const currentProperty = properties.find(
        (property) => property.id === form.propertyId,
      )

      if (form.propertyId && assignedFolder !== currentProperty?.folder) {
        payload.propertyFolder = assignedFolder
      }

      const savedContract = contract.id
        ? await updateContract(contract.id, payload)
        : await createContract(payload)

      await onSaved?.()
      setSavedContractSummary({
        folder: savedContract.folder ?? assignedFolder,
        id: savedContract.id,
        property: savedContract.address ?? propertyDisplayValue,
        propertyId: savedContract.propertyId ?? form.propertyId,
        tenant: savedContract.tenant ?? tenantDisplayValue,
      })
    } catch (apiError) {
      setError(apiError.message)
    } finally {
      setIsSavingAndExiting(false)
    }
  }

  function confirmRenew() {
    const renewalDate = formatDateValue(new Date())
    const renewalEndDate = calculateEndDate(renewalDate, installments)
    const renewedPeriodRows = getPeriodRows(
      Number(installments),
      Number(adjustmentInterval),
    )

    setForm((currentForm) => ({
      ...currentForm,
      endDate: renewalEndDate,
      startDate: renewalDate,
      status: "ACTIVE",
    }))
    setPeriodValues(
      renewedPeriodRows.map(() => ({
        extras: "$ 0,00",
        rent: "",
      })),
    )
    setSurchargeSettings((currentSettings) => ({
      ...currentSettings,
      firstPaymentDate: renewalDate,
    }))
    setTerminationDate("")
    setActiveTab("mainData")
    setIsRenewConfirmationOpen(false)
    setMessage(t("contractRecord.messages.renewed", { date: renewalDate }))
  }

  return (
    <section className="space-y-4 text-sm text-foreground">
      <Card className="border-l-4 border-l-primary bg-card shadow-sm">
        <CardHeader className="border-b bg-muted/30">
          <CardTitle className="text-lg font-semibold text-primary">
            {t("contractRecord.title")}
            {contract.id && (
              <span className="ml-2">
                <ContractStatusBadge expired={form.status === "EXPIRED"} end={form.endDate} terminationDate={terminationDate} />
              </span>
            )}
          </CardTitle>
          <CardAction>
            <Button disabled={savingPanel} onClick={handleBack} size="sm" variant="outline">
              <ArrowLeft />
              {t("actions.back")}
            </Button>
          </CardAction>
        </CardHeader>
      </Card>

      <div className="flex flex-wrap gap-1 border-b bg-card px-2 pt-2 text-sm">
        {tabKeys.map((tabKey, index) => (
          <Button
            key={tabKey}
            disabled={savingPanel}
            onClick={() => {
              setPanelNotice(null)
              setActiveTab(
                index === 0
                  ? "mainData"
                  : index === 1
                    ? "owners"
                    : "tenantAndGuarantors",
              )
            }}
            size="sm"
            variant={
              (index === 0 && activeTab === "mainData") ||
              (index === 1 && activeTab === "owners") ||
              (index === 2 && activeTab === "tenantAndGuarantors")
                ? "secondary"
                : "ghost"
            }
          >
            {t(tabKey)}
          </Button>
        ))}
      </div>

      {message || error ? (
        <div className="border bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
          {error || message}
        </div>
      ) : null}

      {activeTab === "mainData" ? (
      <Card className="overflow-visible">
        <CardHeader className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/20">
          <CardTitle className="text-2xl font-semibold text-primary">
            {t("contractRecord.sections.mainData")}
          </CardTitle>
          <CardAction className="flex max-w-full flex-wrap items-end gap-x-5 gap-y-2">
            <label className="flex max-w-full flex-wrap items-center gap-x-1 text-xs text-muted-foreground">
              {t("propertyDetail.fields.propertyTaxNumber")}:
              <input
                aria-label={t("propertyDetail.fields.propertyTaxNumber")}
                className="h-8 w-36 max-w-full border-b border-transparent bg-transparent px-1 tabular-nums text-foreground focus:border-primary focus:bg-background focus:outline-none"
                disabled={!form.propertyId}
                placeholder="—"
                value={taxNumber}
                onChange={event => {
                  const value = event.target.value
                  setTaxNumberDrafts(current => ({ ...current, [form.propertyId]: value }))
                }}
              />
            </label>
            <DatePickerField
              label={t("contractRecord.fields.startDate")}
              onChange={(value) => updateField("startDate", value)}
              value={form.startDate}
            />
          </CardAction>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="w-full space-y-2 rounded-none border bg-secondary/40 p-3">
            <EntityPicker
              icon={Home}
              label={t("entities.property")}
              name="property"
              onNew={() => setIsNewPropertyOpen(true)}
              onViewData={() => setActiveTab("owners")}
              onSelect={selectProperty}
              options={properties.map((property) => ({
                label: `${property.folder} - ${property.address}`,
                value: property.id,
              }))}
              selectedId={form.propertyId}
              value={propertyDisplayValue}
            />
            <EntityPicker
              icon={User}
              label={t("entities.tenant")}
              name="tenant"
              onNew={() => setIsNewTenantOpen(true)}
              onViewData={() => setActiveTab("tenantAndGuarantors")}
              onSelect={selectTenant}
              options={tenants.map((tenant) => ({
                label: formatPersonName(tenant.person),
                value: tenant.id,
              }))}
              selectedId={form.tenantId}
              value={tenantDisplayValue}
            />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="min-w-0 space-y-6">
              <Section title={t("contractRecord.sections.periods")}>
                <DatePickerField
                  label="Inicio de administración (opcional)"
                  onChange={setAdministrationStart}
                  value={administrationStart}
                />
                {!initiallyReviewed && (
                  <div className="space-y-2 rounded border p-3 text-sm">
                    <p>Contrato importado. Revisá importes, conceptos y saldos anteriores antes de liquidar. Sin inicio de administración se consideran todos los períodos del contrato.</p>
                    <label className="flex items-center gap-2">
                      <input type="checkbox" checked={legacyReviewed}
                        onChange={(event) => setLegacyReviewed(event.target.checked)} />
                      Saldos y conceptos revisados; habilitar liquidaciones
                    </label>
                  </div>
                )}
                <div className="grid gap-3 md:grid-cols-[160px_70px_110px_75px_120px]">
                  <DatePickerField
                    label={t("contractRecord.fields.start")}
                    onChange={updateStartDate}
                    placement="right"
                    value={form.startDate}
                  />
                  <Field
                    label={t("contractRecord.fields.installments")}
                    onChange={(event) => updateInstallments(event.target.value)}
                    value={installments}
                  />
                  <Field
                    label={t("contractRecord.fields.end")}
                    onChange={(event) => updateField("endDate", event.target.value)}
                    value={form.endDate}
                  />
                  <Field
                    label="ajuste"
                    max="12"
                    min="0"
                    onChange={(event) => updateAdjustmentInterval(event.target.value)}
                    type="number"
                    value={adjustmentInterval}
                  />
                  <div className="space-y-1">
                    <Label className="text-xs font-medium text-foreground">Tipo</Label>
                    <div className="grid grid-cols-3 gap-1">
                      {["ICL", "IPC", "OTRO"].map((option) => (
                        <label
                          className="flex h-6 items-center justify-center gap-1 text-[11px] font-medium leading-none"
                          key={option}
                        >
                          <span>{option}</span>
                          <input
                            checked={adjustmentType === option}
                            className="size-2.5 accent-primary"
                            onChange={() => setAdjustmentType(option)}
                            type="checkbox"
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                </div>

                {indexed && periodRows.length > 1 && (
                  <p className="text-xs text-muted-foreground" role="status">
                    {!currentSeries ? "Consultando índices…" : currentSeries.error
                      ? "No se pudo consultar el índice. Revisá los importes antes de guardar."
                      : adjustmentType === "IPC"
                        ? "IPC nacional (INDEC), con dos meses de desfase."
                        : "ICL diario (BCRA) al inicio de cada período."}
                    {" "}Cada importe manual pasa a ser la base de los ajustes siguientes.
                  </p>
                )}
                {periodRows.map((untilInstallment, index) => (
                  <div
                    className="grid gap-3 md:grid-cols-[220px_120px_180px]"
                    key={untilInstallment}
                  >
                    <div>
                      <Field
                        className={periodValues[index]?.manual
                          ? "border-border bg-background font-medium text-green-700 dark:text-green-400"
                          : undefined}
                        label={t("contractRecord.fields.rentPeriod", {
                          period: getPeriodLabel(index, t),
                        })}
                        onChange={(event) => updatePeriodValue(index, "rent", event.target.value)}
                        value={periodValues[index]?.rent ?? ""}
                      />
                      {periodValues[index]?.manual && (
                        <span className="mr-2 text-xs font-medium text-green-700 dark:text-green-400">
                          Manual
                        </span>
                      )}
                      {indexed && index > 0 && (
                        <span className="mt-1 inline-block text-xs text-muted-foreground">
                          {periodValues[index]?.adjustment ? (
                            <span>
                              {adjustmentType} · {periodValues[index].adjustment.from} → {periodValues[index].adjustment.to}
                            </span>
                          ) : periodValues[index]?.rent || periodValues[index]?.manual ? (
                            <button className="underline" type="button"
                              onClick={() => updatePeriodValue(index, "rent", null)}>
                              Volver a {adjustmentType}
                            </button>
                          ) : periodValues[index]?.pendingUntil
                            ? `Ajuste el ${periodValues[index].pendingUntil.split("-").reverse().join("/")}`
                            : "Pendiente de base o índice"}
                        </span>
                      )}
                    </div>
                    <Field
                      label={t("contractRecord.fields.untilInstallment")}
                      value={`${untilInstallment}`}
                    />
                    <Field
                      label={t("contractRecord.fields.extras")}
                      onChange={(event) =>
                        updatePeriodValue(index, "extras", event.target.value)
                      }
                      value={periodValues[index]?.extras ?? "$ 0,00"}
                    />
                  </div>
                ))}
              </Section>

              <Section title={t("contractRecord.sections.supplies")}>
                <div className="grid gap-3 sm:grid-cols-3">
                  {supplies.map((service) => (
                    <div key={service} className="space-y-3">
                      <Field
                        label={t(`contractRecord.fields.supply.${service}`)}
                        inputMode="numeric"
                        disabled={!form.propertyId}
                        value={supplyNumbers[service] ?? ""}
                        onChange={(event) => {
                          const value = event.target.value
                          setSupplyDrafts(previous => ({
                            ...previous,
                            [form.propertyId]: { ...previous[form.propertyId], [service]: value },
                          }))
                        }}
                      />
                      <Field
                        name={service + "-percentage"}
                        label={t("contractRecord.fields.percentage")}
                        ariaLabel={t(`contractRecord.fields.supply.${service}`) + " · " + t("contractRecord.fields.percentage")}
                        inputMode="decimal"
                        value={percentageInputs[service] ?? 100}
                        onChange={(event) => {
                          const value = event.target.value
                          setPercentageInputs(previous => ({ ...previous, [service]: value }))
                        }}
                      />
                      {!Number.isFinite(supplyPercentages[service]) && (
                        <p className="text-sm text-destructive">{t("contractRecord.invalidPercentage")}</p>
                      )}
                    </div>
                  ))}
                </div>
              </Section>
            </div>

            <div className="space-y-6">
              <Section title={t("contractRecord.sections.surcharges")}>
                <div className="grid items-end gap-3 sm:grid-cols-3">
                  <Field
                    onChange={(event) =>
                      updateSurchargeSetting("firstPaymentDate", event.target.value)
                    }
                    value={surchargeSettings.firstPaymentDate}
                    label={t("contractRecord.fields.firstPaymentDate")}
                  />
                  <Field
                    onChange={(event) =>
                      updateSurchargeSetting("graceDays", event.target.value)
                    }
                    value={surchargeSettings.graceDays}
                    label={t("contractRecord.fields.graceDays")}
                  />
                  <Field
                    onChange={(event) =>
                      updateSurchargeSetting("chargeFromDay", event.target.value)
                    }
                    value={surchargeSettings.chargeFromDay}
                    label={t("contractRecord.fields.chargeFromDay")}
                  />
                  <Field
                    onChange={(event) =>
                      updateSurchargeSetting("finalPayment", event.target.value)
                    }
                    value={surchargeSettings.finalPayment}
                    label={t("contractRecord.fields.finalPayment")}
                  />
                  <Field
                    onChange={(event) =>
                      updateSurchargeSetting(
                        "dailyPercentagePoints",
                        event.target.value,
                      )
                    }
                    value={surchargeSettings.dailyPercentagePoints}
                    label={t("contractRecord.fields.dailyPercentagePoints")}
                  />
                  <Field
                    onChange={(event) =>
                      updateSurchargeSetting("fixedDailyPoints", event.target.value)
                    }
                    value={surchargeSettings.fixedDailyPoints}
                    label={t("contractRecord.fields.fixedDailyPoints")}
                  />
                </div>
              </Section>

              <Section title={t("contractRecord.sections.progress")}>
                <ContractProgress
                  start={form.startDate}
                  end={form.endDate}
                  status={form.status}
                  terminationDate={terminationDate}
                />
              </Section>

              <Section title={t("contractRecord.sections.terminate")}>
                <div className="grid max-w-sm gap-3 md:grid-cols-[220px_100px] md:items-end">
                  <DatePickerField
                    label={t("contractRecord.fields.date")}
                    onChange={setTerminationDate}
                    placement="top"
                    value={terminationDate}
                  />
                  <label className="flex items-center gap-2 pb-2 text-sm font-medium">
                    <input className="size-4 accent-primary" type="checkbox" />
                    {t("contractRecord.fields.termination")}
                  </label>
                </div>
              </Section>
            </div>
          </div>

        </CardContent>
      </Card>
      ) : null}

      {activeTab !== "mainData" && (
        <Card>
          <CardContent className="space-y-5 pt-5">
            <fieldset
              className="min-w-0"
              disabled={savingPanel || isSavingAndExiting || (activeTab === "owners" ? !owner || !selectedProperty : !selectedTenant)}
              onChange={() => setPanelNotice(null)}
            >
              {activeTab === "owners" ? (
                <ContractOwnersPanel
                  owner={owner}
                  values={{ folder: form.folder, address: propertyDisplayValue, ...ownerPanel, ...ownerValues }}
                  onChange={(key, value) => {
                    if (key === "ownerDni" || key === "ownerCbu") {
                      setOwnerDraft({ id: owner.id, values: { ...ownerValues, [key]: value } })
                    } else {
                      setOwnerEdits(current => ({ ...current, [key]: value }))
                    }
                  }}
                />
              ) : (
                <TenantAndGuarantorsPanel people={people} onChange={next => {
                  setPanelNotice(null)
                  setPeopleDraft(next)
                }} />
              )}
            </fieldset>
            <div className="flex flex-wrap items-center justify-end gap-3 border-t pt-4">
              {panelNotice && (
                <p role={panelNotice.success ? "status" : "alert"}
                  className={panelNotice.success ? "mr-auto font-medium text-green-700 dark:text-green-400" : "mr-auto text-destructive"}>
                  {panelNotice.text}
                </p>
              )}
              <Button disabled={savingPanel} onClick={() => setActiveTab("mainData")} variant="outline">
                <ArrowLeft />{t("actions.back")}
              </Button>
              <Button
                disabled={savingPanel || isSavingAndExiting || (activeTab === "owners" ? !owner || !selectedProperty : !selectedTenant)}
                onClick={savePanel}
              >
                <Save />{t("actions.save")}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {activeTab === "mainData" ? (
        <div className="flex flex-wrap gap-2 border bg-muted/40 p-2">
          <ToolbarButton
            icon={Trash2}
            onClick={handleDelete}
            variant={pendingDelete ? "destructive" : "secondary"}
          >
            {pendingDelete ? t("actions.confirm") : t("actions.delete")}
          </ToolbarButton>
          {pendingDelete ? (
          <ToolbarButton
            icon={ArrowLeft}
            onClick={() => {
              setPendingDelete(false)
              setMessage("")
            }}
            variant="outline"
          >
            {t("actions.cancel")}
          </ToolbarButton>
          ) : null}
          <ToolbarButton icon={RotateCcw} onClick={handleRenew}>
            {t("actions.renew")}
          </ToolbarButton>
          <ToolbarButton
            disabled={isSavingAndExiting || awaitingAdjustment}
            icon={Save}
            onClick={() => handleSaveAndExit()}
          >
            {t("actions.saveAndExit")}
          </ToolbarButton>
        </div>
      ) : null}

      {isNewPropertyOpen ? (
        <NewPropertyModal
          onClose={() => setIsNewPropertyOpen(false)}
          onSaved={(property) => {
            setProperties((currentProperties) => [property, ...currentProperties])
            setForm((currentForm) => ({
              ...currentForm,
              folder: property.folder,
              ownerId:
                property.owners.find((propertyOwner) => propertyOwner.isPrimary)
                  ?.ownerId ??
                property.owners[0]?.ownerId ??
                currentForm.ownerId,
              propertyId: property.id,
            }))
          }}
        />
      ) : null}
      {isNewTenantOpen ? (
        <NewTenantModal
          onClose={() => setIsNewTenantOpen(false)}
          onSaved={(tenant) => {
            setTenants((currentTenants) => [tenant, ...currentTenants])
            selectTenant(tenant.id)
          }}
        />
      ) : null}
      {isRenewConfirmationOpen ? (
        <ConfirmationModal
          message={t("contractRecord.messages.confirmRenew")}
          onAccept={confirmRenew}
          onCancel={() => setIsRenewConfirmationOpen(false)}
          title={t("contractRecord.renewModal.title")}
        />
      ) : null}
	      {isUnsavedChangesOpen ? (
	        <UnsavedChangesModal
	          isSaving={isSavingAndExiting || awaitingAdjustment}
	          onCancel={() => setIsUnsavedChangesOpen(false)}
	          onDiscard={onBack}
	          onSave={() => handleSaveAndExit()}
	        />
	      ) : null}
	      {isPastPeriodsConfirmationOpen ? (
	        <PastPeriodsConfirmationModal
	          onDeletePrevious={() => {
	            setIsPastPeriodsConfirmationOpen(false)
	            handleSaveAndExit(true)
	          }}
	          onKeepPrevious={() => {
	            setIsPastPeriodsConfirmationOpen(false)
	            handleSaveAndExit(false)
	          }}
	        />
	      ) : null}
      {savedContractSummary ? (
        <SavedContractModal
          folder={savedContractSummary.folder}
          onAccept={acceptSavedContract}
          property={savedContractSummary.property}
          tenant={savedContractSummary.tenant}
        />
      ) : null}
    </section>
  )

  async function acceptSavedContract(nextFolder) {
    const trimmedFolder = String(nextFolder ?? "").trim()
    const finalFolder = trimmedFolder || savedContractSummary.folder

    setError("")

    try {
      if (finalFolder !== savedContractSummary.folder) {
        if (savedContractSummary.propertyId) {
          await updateProperty(savedContractSummary.propertyId, {
            folder: finalFolder,
          })
        }

        if (savedContractSummary.id) {
          await updateContract(savedContractSummary.id, {
            folder: finalFolder,
          })
        }

        await onSaved?.()
      }

      setSavedContractSummary(null)
      onBack()
    } catch (apiError) {
      setError(apiError.message)
    }
  }
}

function TenantAndGuarantorsPanel({ people, onChange }) {
  const { t } = useTranslation()
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {["tenants", "guarantors"].map(group => {
        const rows = people[group]
        const title = t(group === "tenants" ? "contractRecord.sections.tenant" : "contractRecord.sections.guarantors")
        return (
          <section key={group} className="space-y-6">
            {rows.map((person, index) => (
              <section key={index} className="space-y-3">
                <PanelTitle>{index ? `${title} ${index + 1}` : title}</PanelTitle>
                {Object.entries(personFields).map(([key, field]) => (
                  <Field
                    key={key}
                    name={`${group}-${index}-${key}`}
                    value={person[key] ?? ""}
                    label={t(`newTenant.fields.${field}`)}
                    onChange={event => onChange({
                      ...people,
                      [group]: rows.map((row, i) => i === index ? { ...row, [key]: event.target.value } : row),
                    })}
                  />
                ))}
              </section>
            ))}
            <Button onClick={() => onChange({ ...people, [group]: [...rows, {}] })} variant="outline">
              <Plus />{t("newTenant.actions.addAnother")}
            </Button>
          </section>
        )
      })}
    </div>
  )
}

function ContractOwnersPanel({ owner, values, onChange }) {
  const { t } = useTranslation()
  const bind = key => ({ value: values[key], onChange: event => onChange(key, event.target.value) })

  return (
    <div className="overflow-x-auto">
      <div className="grid min-w-[900px] gap-8 lg:grid-cols-[minmax(360px,1fr)_minmax(520px,1.7fr)]">
        <section className="space-y-4">
          <PanelTitle>{t("contractOwners.sections.mainData")}</PanelTitle>
          <Field {...bind("folder")} label={t("propertyDetail.fields.folder")} />
          <Field
            {...bind("address")}
            label={t("propertyDetail.fields.address")}
          />
          <div className="space-y-1">
            <Label>
              {t("contractOwners.fields.description")}:
            </Label>
            <Input {...bind("description")} />
          </div>
        </section>

        <section className="space-y-4">
          <PanelTitle>{t("contractOwners.sections.owners")}</PanelTitle>
          <div className="space-y-4">
            <div className="grid gap-4 md:grid-cols-[minmax(260px,1fr)_120px_220px]">
              <Field
                value={owner ? formatPersonName(owner.person) : ""}
                readOnly
                label={t("propertyDetail.fields.owner")}
              />
              <Field
                {...bind("participation")}
                label={t("propertyDetail.fields.participation")}
              />
              <div className="space-y-1">
                <Label className="font-medium text-foreground">
                  {t("propertyDetail.fields.administration")}
                </Label>
                <div className="grid grid-cols-[1fr_80px] gap-2">
                  <Input
                    aria-label={t("propertyDetail.fields.administration")}
                    {...bind("administration")}
                    inputMode="decimal"
                  />
                  <select
                    aria-label="Tipo de administracion"
                    className="h-9 border border-input bg-background px-2 text-sm text-foreground"
                    {...bind("administrationMode")}
                  >
                    <option value="percent">%</option>
                    <option value="fixed">$</option>
                  </select>
                </div>
              </div>
            </div>
            <div className="grid gap-4 md:grid-cols-[1fr_1.5fr]">
              <Field
                label={t("contractOwners.fields.document")}
                inputMode="numeric"
                disabled={!owner}
                value={values.ownerDni}
                onChange={event => onChange("ownerDni", event.target.value)}
              />
              <Field
                label={t("contractOwners.fields.bankAccountCbu")}
                disabled={!owner}
                value={values.ownerCbu}
                onChange={event => onChange("ownerCbu", event.target.value)}
              />
            </div>
            <p className="text-xs text-muted-foreground">{t("contractOwners.sharedDetails")}</p>
          </div>
        </section>
      </div>
    </div>
  )
}

function PanelTitle({ children }) {
  return (
    <h2 className="border-b border-primary/40 pb-1 text-2xl font-semibold text-primary">
      {children}
    </h2>
  )
}

function EntityPicker({
  icon: Icon,
  label,
  name,
  onNew,
  onSelect,
  onViewData,
  options,
  selectedId,
  value,
}) {
  const { t } = useTranslation()

  return (
    <div className="grid w-full items-end gap-2 md:grid-cols-[170px_minmax(180px,1fr)_90px_minmax(180px,1fr)_120px]">
      <Button className="h-8 justify-start" onClick={onNew} size="sm" variant="outline">
        <Icon />
        {t("actions.newEntity", { entity: label })}
      </Button>
      <select
        aria-label={t("actions.selectEntity", { entity: label })}
        className="h-8 border border-input bg-background px-2 text-sm text-foreground"
        onChange={(event) => onSelect(event.target.value)}
        value={selectedId}
      >
        <option value="">{t("actions.choose")}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <Label className="pb-1 font-medium text-foreground" htmlFor={name}>
        {label}
      </Label>
      <Input aria-label={label} id={name} name={name} readOnly value={value} />
      <Button onClick={onViewData} size="sm" variant="outline">
        <Home />
        {t("actions.viewData")}
      </Button>
    </div>
  )
}

function ContractProgress({ start, end, status, terminationDate }) {
  const { t } = useTranslation()
  if (isProgressInactive({ status, end, terminationDate })) {
    return (
      <div className="flex flex-wrap items-center justify-center gap-6 py-2 sm:gap-10">
        <div aria-hidden="true" className="size-32 rounded-full border-[14px] border-slate-200 dark:border-slate-600" />
        <p className="text-sm font-medium text-muted-foreground">{t("contractRecord.progress.inactive")}</p>
      </div>
    )
  }
  const progress = contractProgress(start, end)
  if (!progress) {
    return <p className="text-sm text-muted-foreground">{t("contractRecord.progress.dates")}</p>
  }

  const { completed, remaining, percent } = progress
  return (
    <div className="flex flex-wrap items-center justify-center gap-6 py-2 sm:gap-10">
      <div className="relative grid size-32 shrink-0 place-items-center">
        <svg aria-hidden="true" viewBox="0 0 100 100" className="absolute inset-0 -rotate-90" fill="none" strokeWidth="11">
          <circle cx="50" cy="50" r="43" stroke="currentColor" className="text-slate-200 dark:text-slate-600" />
          <circle cx="50" cy="50" r="43" stroke="currentColor" className="text-primary"
            pathLength={completed + remaining} strokeDasharray={completed + " " + remaining} />
        </svg>
        <span className="text-2xl font-semibold tabular-nums">{percent}%</span>
      </div>
      <dl className="space-y-3 text-sm">
        {[
          ["completed", completed, "bg-primary"],
          ["remaining", remaining, "bg-slate-200 dark:bg-slate-600"],
        ].map(([key, count, color]) => (
          <div key={key} className="flex items-center justify-between gap-5">
            <dt className="flex items-center gap-2">
              <span className={`size-3 rounded-full ${color}`} />
              {t(`contractRecord.progress.${key}`)}
            </dt>
            <dd className="text-lg font-semibold tabular-nums">{count}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

function Section({ children, title }) {
  return (
    <Card className="overflow-visible" size="sm">
      <CardHeader>
        <CardTitle className="border-b border-primary/40 pb-1 text-xl font-semibold text-primary">
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">{children}</CardContent>
    </Card>
  )
}

function Field({
  ariaLabel,
  className,
  defaultValue = "",
  disabled,
  readOnly,
  inputMode,
  label,
  max,
  min,
  name,
  onChange,
  type = "text",
  value,
}) {
  return (
    <div className="space-y-1">
      {label ? (
        <Label className="font-medium text-foreground" htmlFor={name ?? label}>
          {label}
        </Label>
      ) : null}
      <Input
        aria-label={ariaLabel}
        className={className ?? "border-border bg-background text-foreground"}
        defaultValue={value === undefined ? defaultValue : undefined}
        id={name ?? label}
        disabled={disabled}
        readOnly={readOnly}
        inputMode={inputMode}
        max={max}
        min={min}
        name={name}
        onChange={onChange}
        type={type}
        value={value}
      />
    </div>
  )
}

function DatePickerField({ label, onChange, placement = "bottom", value }) {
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
	          onFocus={() => setIsOpen(true)}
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
        <div
          className={[
            "absolute right-0 z-50 w-72 border bg-popover p-3 text-popover-foreground shadow-lg",
            placement === "top"
              ? "bottom-0 left-full right-auto ml-3"
              : placement === "right"
                ? "left-full right-auto top-0 ml-3"
              : "top-full mt-2",
          ].join(" ")}
        >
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
                    isSelected ? "bg-primary text-primary-foreground hover:bg-primary" : "",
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

function ToolbarButton({
  children,
  disabled = false,
  icon: Icon,
  onClick,
  variant = "secondary",
}) {
  return (
    <Button disabled={disabled} onClick={onClick} size="sm" variant={variant}>
      <Icon />
      {children}
    </Button>
  )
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

function parseDateValue(value) {
  const [day, month, year] = value.split("/").map(Number)
  const date = new Date(year, month - 1, day)

  return Number.isNaN(date.getTime()) ? null : date
}

function formatDateValue(date) {
  return new Intl.DateTimeFormat("es-AR").format(date)
}

function getPeriodLabel(index, translate) {
  return periodKeys[index] ? translate(periodKeys[index]) : `${index + 1}to.`
}

function getContractSettings(contract) {
  const settings = contract.settings ?? {}
  const periods = settings.periods ?? {}
  const surcharges = settings.surcharges ?? {}

  return {
    periods: {
      adjustmentInterval:
        periods.adjustmentInterval ??
        getStoredContractSetting(contract.id, "adjustmentInterval", "4"),
      adjustmentType:
        periods.adjustmentType ??
        getStoredContractSetting(contract.id, "adjustmentType", ""),
      installments: periods.installments ?? "24",
      rows: Array.isArray(periods.rows) ? periods.rows : [],
      skipPastPeriods: periods.skipPastPeriods ?? false,
      pendingFrom: periods.pendingFrom ?? null,
    },
    surcharges: {
      chargeFromDay:
        surcharges.chargeFromDay ??
        getStoredContractSetting(contract.id, "chargeFromDay", "1"),
      dailyPercentagePoints:
        surcharges.dailyPercentagePoints ??
        getStoredContractSetting(contract.id, "dailyPercentagePoints", "1,00%"),
      finalPayment:
        surcharges.finalPayment ??
        getStoredContractSetting(contract.id, "finalPayment", "10"),
      firstPaymentDate:
        surcharges.firstPaymentDate ??
        getStoredContractSetting(contract.id, "firstPaymentDate", "1/1/2026"),
      fixedDailyPoints:
        surcharges.fixedDailyPoints ??
        getStoredContractSetting(contract.id, "fixedDailyPoints", "$0,00"),
      graceDays:
        surcharges.graceDays ??
        getStoredContractSetting(contract.id, "graceDays", "10"),
    },
    termination: settings.termination ?? {},
  }
}

function buildContractSettings({
  adjustmentInterval,
  adjustmentType,
  installments,
  periodRows,
  periodValues,
  surchargeSettings,
  skipPastPeriods = false,
  pendingFrom = null,
  terminationDate,
}) {
  return {
    periods: {
      adjustmentInterval,
      adjustmentType,
      installments,
      rows: periodRows.map((untilInstallment, index) => ({
        extras: periodValues[index]?.extras ?? "$ 0,00",
        rent: periodValues[index]?.rent ?? "",
        ...(periodValues[index]?.adjustment ? { adjustment: periodValues[index].adjustment } : {}),
        ...(periodValues[index]?.manual ? { manual: true } : {}),
        untilInstallment,
      })),
      skipPastPeriods,
      pendingFrom,
    },
    surcharges: surchargeSettings,
    termination: {
      date: terminationDate,
    },
  }
}

function getContractRecordSnapshot({
  adjustmentInterval,
  adjustmentType,
  form,
  installments,
  periodRows,
  periodValues,
  surchargeSettings,
  skipPastPeriods,
  terminationDate,
}) {
  return JSON.stringify({
    adjustmentInterval: String(adjustmentInterval ?? ""),
    adjustmentType: String(adjustmentType ?? ""),
    form: {
      endDate: form.endDate ?? "",
      folder: form.folder ?? "",
      ownerId: form.ownerId ?? "",
      propertyId: form.propertyId ?? "",
      startDate: form.startDate ?? "",
      status: form.status ?? "",
      tenantId: form.tenantId ?? "",
    },
    settings: buildContractSettings({
      adjustmentInterval,
      adjustmentType,
      installments,
      periodRows,
      periodValues,
      surchargeSettings,
      skipPastPeriods,
      terminationDate,
    }),
  })
}

function getStoredContractSetting(contractId, key, fallbackValue) {
  if (!contractId || typeof window === "undefined") {
    return fallbackValue
  }

  return (
    window.localStorage.getItem(`contract-record:${contractId}:${key}`) ??
    fallbackValue
  )
}

function getNextAvailableFolder(properties) {
  const usedFolders = new Set(
    properties
      .map((property) => Number(property.folder))
      .filter((folder) => Number.isFinite(folder)),
  )
  let nextFolder = 0

  while (usedFolders.has(nextFolder)) {
    nextFolder += 1
  }

  return String(nextFolder)
}

function formatMoneyInput(value) {
  const digits = String(value ?? "").replace(/\D/g, "")

  if (!digits) {
    return ""
  }

  return `$ ${new Intl.NumberFormat("es-AR", {
    maximumFractionDigits: 0,
    minimumFractionDigits: 0,
  }).format(Number(digits))}`
}

function isBeforeCurrentMonth(dateValue) {
  const date = parseDateValue(dateValue)

  if (!date) {
    return false
  }

  const today = new Date()
  const currentMonthStart = new Date(today.getFullYear(), today.getMonth(), 1)

  return date < currentMonthStart
}

function ConfirmationModal({ message, onAccept, onCancel, title }) {
  const { t } = useTranslation()

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/70 p-4">
      <Card className="w-full max-w-md shadow-lg">
        <CardHeader className="border-b">
          <CardTitle className="text-lg font-semibold text-primary">
            {title}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-5 pt-5">
          <p className="text-sm text-foreground">{message}</p>
          <div className="flex justify-end gap-2">
            <Button onClick={onCancel} variant="outline">
              {t("actions.cancel")}
            </Button>
            <Button onClick={onAccept}>
              {t("actions.accept")}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

function PastPeriodsConfirmationModal({ onDeletePrevious, onKeepPrevious }) {
  const { t } = useTranslation()

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/70 p-4">
      <Card className="w-full max-w-md shadow-lg">
        <CardHeader className="border-b">
          <CardTitle className="text-lg font-semibold text-primary">
            {t("contractRecord.pastPeriodsModal.title")}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-5 pt-5">
          <p className="text-sm text-foreground">
            {t("contractRecord.pastPeriodsModal.message")}
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button onClick={onKeepPrevious} variant="outline">
              {t("contractRecord.pastPeriodsModal.keep")}
            </Button>
            <Button onClick={onDeletePrevious}>
              {t("contractRecord.pastPeriodsModal.delete")}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

function UnsavedChangesModal({ isSaving, onCancel, onDiscard, onSave }) {
  const { t } = useTranslation()

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/70 p-4">
      <Card className="w-full max-w-md shadow-lg">
        <CardHeader className="border-b">
          <CardTitle className="text-lg font-semibold text-primary">
            {t("contractRecord.unsavedChanges.title")}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-5 pt-5">
          <p className="text-sm text-foreground">
            {t("contractRecord.unsavedChanges.message")}
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button onClick={onCancel} variant="outline">
              {t("actions.cancel")}
            </Button>
            <Button onClick={onDiscard} variant="secondary">
              {t("contractRecord.unsavedChanges.discard")}
            </Button>
            <Button disabled={isSaving} onClick={onSave}>
              {t("contractRecord.unsavedChanges.save")}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

function SavedContractModal({ folder, onAccept, property, tenant }) {
  const { t } = useTranslation()
  const [nextFolder, setNextFolder] = useState(folder)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/70 p-4">
      <Card className="w-full max-w-md shadow-lg">
        <CardHeader className="border-b">
          <CardTitle className="text-lg font-semibold text-primary">
            {t("contractRecord.saveModal.title")}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-5 pt-5">
          <p className="text-sm text-foreground">
            {t("contractRecord.saveModal.message", {
              folder,
              property,
              tenant,
            })}
          </p>
          <div className="space-y-1">
            <Label htmlFor="saved-contract-folder">
              {t("propertyDetail.fields.folder")}
            </Label>
            <Input
              id="saved-contract-folder"
              onChange={(event) => setNextFolder(event.target.value)}
              value={nextFolder}
            />
          </div>
          <div className="flex justify-end">
            <Button onClick={() => onAccept(nextFolder)}>
              {t("actions.accept")}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

function saveContractRecordSetting(contractId, key, value) {
  if (!contractId || typeof window === "undefined") {
    return
  }

  window.localStorage.setItem(`contract-record:${contractId}:${key}`, value)
}

function formatPersonName(person) {
  return `${person.lastName}, ${person.firstName}`.toLowerCase()
}

export { ContractRecord }
