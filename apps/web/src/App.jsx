import { lazy, Suspense, useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { Moon, Palette, Sun } from "lucide-react"

import { ContractRecord } from "@/components/ContractRecord"
import { ContractsTable } from "@/components/ContractsTable"
import { PropertyDetail } from "@/components/PropertyDetail"
import { Label } from "@/components/ui/label"
import { i18nOptions } from "@/i18n"
import { getContracts } from "@/services/contractsService"

const MonthlySettlements = lazy(() => import("@/components/MonthlySettlements"))

const RentSettlement = lazy(() => import("@/components/RentSettlement").then(module => ({ default: module.RentSettlement })))

const themeFamilyOptions = ["default", "claudePlus", "deSwissDesign"]
const colorModeOptions = ["light", "dark"]

function App() {
  const [contractsState, setContractsState] = useState({
    contracts: [],
    error: null,
    isLoading: true,
  })
  const [view, setView] = useState({ name: "contracts" })
  const [themeSettings, setThemeSettings] = useState(getInitialTheme)
  const themeFamily = themeSettings.family
  const colorMode = themeSettings.mode
  const { i18n, t } = useTranslation()

  useEffect(() => {
    let ignore = false

    loadContracts()

    async function loadContracts() {
      try {
        const apiContracts = await getContracts()

        if (!ignore) {
          setContractsState({
            contracts: apiContracts,
            error: null,
            isLoading: false,
          })
        }
      } catch (error) {
        if (!ignore) {
          setContractsState({
            contracts: [],
            error,
            isLoading: false,
          })
        }
      }
    }

    return () => {
      ignore = true
    }
  }, [])

  async function refreshContracts() {
    setContractsState((currentState) => ({
      ...currentState,
      isLoading: true,
    }))

    try {
      const apiContracts = await getContracts()

      setContractsState({
        contracts: apiContracts,
        error: null,
        isLoading: false,
      })
    } catch (error) {
      setContractsState({
        contracts: [],
        error,
        isLoading: false,
      })
    }
  }

  function handleLocaleChange(nextLocale) {
    localStorage.setItem("locale", nextLocale)
    i18n.changeLanguage(nextLocale)
  }

  function setThemeFamily(nextThemeFamily) {
    applyTheme(nextThemeFamily, colorMode)
    localStorage.setItem("themeFamily", nextThemeFamily)
    setThemeSettings({ family: nextThemeFamily, mode: colorMode })
  }

  function setColorMode(nextColorMode) {
    applyTheme(themeFamily, nextColorMode)
    localStorage.setItem("colorMode", nextColorMode)
    setThemeSettings({ family: themeFamily, mode: nextColorMode })
  }

  return (
    <main className="min-h-screen bg-muted/40 p-8 pb-16 text-foreground">
      <div className={`mx-auto w-full ${view.name === "monthly" ? "" : "max-w-6xl"}`}>
        <div className="mb-4 flex justify-end gap-4">
          <div className="flex items-center gap-2">
            <Label htmlFor="locale">{t("language.label")}</Label>
            <select
              className="h-8 border border-input bg-background px-2 text-xs"
              id="locale"
              onChange={(event) => handleLocaleChange(event.target.value)}
              value={i18n.language}
            >
              {i18nOptions.map((availableLocale) => (
                <option key={availableLocale} value={availableLocale}>
                  {t(`language.${availableLocale}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <Label htmlFor="theme-family">{t("themeFamily.label")}</Label>
            <select
              className="h-8 border border-input bg-background px-2 text-xs"
              id="theme-family"
              onChange={(event) => setThemeFamily(event.target.value)}
              value={themeFamily}
            >
              {themeFamilyOptions.map((availableThemeFamily) => (
                <option key={availableThemeFamily} value={availableThemeFamily}>
                  {t(`themeFamily.${availableThemeFamily}`)}
                </option>
              ))}
            </select>
            <Palette className="size-4 text-muted-foreground" />
          </div>
          <div className="flex items-center gap-2">
            <Label htmlFor="color-mode">{t("colorMode.label")}</Label>
            <select
              className="h-8 border border-input bg-background px-2 text-xs"
              id="color-mode"
              onChange={(event) => setColorMode(event.target.value)}
              value={colorMode}
            >
              {colorModeOptions.map((availableColorMode) => (
                <option key={availableColorMode} value={availableColorMode}>
                  {t(`colorMode.${availableColorMode}`)}
                </option>
              ))}
            </select>
            {colorMode === "dark" ? (
              <Moon className="size-4 text-muted-foreground" />
            ) : (
              <Sun className="size-4 text-muted-foreground" />
            )}
          </div>
        </div>
        {view.name === "contract" ? (
          <ContractRecord
            contract={view.contract}
            onBack={() => setView({ name: "contracts" })}
            onSaved={refreshContracts}
          />
        ) : null}
        {view.name === "property" ? (
          <PropertyDetail
            onBack={() => setView({ name: "contracts" })}
            property={view.property}
            onSaved={refreshContracts}
          />
        ) : null}
        {view.name === "monthly" ? (
          <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">Cargando liquidador…</p>}>
            <MonthlySettlements onBack={() => {
              setView({ name: "contracts" })
              refreshContracts()
            }} />
          </Suspense>
        ) : null}
        {view.name === "rentSettlement" ? (
          <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">Cargando estado de cuenta…</p>}>
            <RentSettlement
              contract={view.contract}
              onBack={() => {
                setView({ name: "contracts" })
                refreshContracts()
              }}
            />
          </Suspense>
        ) : null}
        {view.name === "contracts" ? (
          <ContractsTable
            contracts={contractsState.contracts}
            error={contractsState.error}
            isLoading={contractsState.isLoading}
            onContractsChanged={refreshContracts}
            onOpenMonthlySettlements={() => setView({ name: "monthly" })}
            onOpenContract={(contract) => setView({ name: "contract", contract })}
            onOpenProperty={(property) => setView({ name: "property", property })}
            onOpenRentSettlement={(contract) =>
              setView({ name: "rentSettlement", contract })
            }
          />
        ) : null}
      </div>
    </main>
  )
}

function getInitialTheme() {
  const storedThemeFamily = localStorage.getItem("themeFamily")
  const storedColorMode = localStorage.getItem("colorMode")
  const legacyTheme = localStorage.getItem("theme")
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches
  const fallbackColorMode = prefersDark ? "dark" : "light"
  const family = themeFamilyOptions.includes(storedThemeFamily)
    ? storedThemeFamily
    : legacyTheme === "claudePlus"
      ? "claudePlus"
      : legacyTheme === "deSwissDesign"
        ? "deSwissDesign"
      : "default"
  const mode = colorModeOptions.includes(storedColorMode)
    ? storedColorMode
    : colorModeOptions.includes(legacyTheme)
      ? legacyTheme
      : fallbackColorMode

  applyTheme(family, mode)

  return { family, mode }
}

function applyTheme(themeFamily, colorMode) {
  document.documentElement.classList.toggle("dark", colorMode === "dark")
  document.documentElement.classList.toggle(
    "theme-claude-plus",
    themeFamily === "claudePlus",
  )
  document.documentElement.classList.toggle(
    "theme-de-swiss-design",
    themeFamily === "deSwissDesign",
  )
}

export default App
