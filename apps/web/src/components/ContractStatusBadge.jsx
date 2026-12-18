import { useTranslation } from "react-i18next"

import { Badge } from "@/components/ui/badge"
import { contractEndStatus } from "@/lib/contractDates"

function ContractStatusBadge({ expired, end, terminationDate, endStatus = contractEndStatus(end, new Date(), terminationDate) }) {
  const { t } = useTranslation()

  const closed = endStatus === "finalized" || endStatus === "terminated"
  const warning = expired || closed ? null : endStatus
  const label = closed ? `status.${endStatus}` : expired ? "status.expired" : "status.activeRent"
  const description = warning ? t(`status.endWarning.${warning}`) : undefined
  const warningColor = {
    oneMonth: "bg-red-200 text-red-950 dark:bg-red-400 dark:text-red-950",
    twoMonths: "bg-amber-200 text-amber-950 dark:bg-amber-400 dark:text-amber-950",
  }

  return (
    <Badge variant={closed ? "outline" : expired ? "destructive" : "secondary"} className={warningColor[warning]} title={description}>
      {t(label)}
      {description ? <span className="sr-only"> {description}</span> : null}
    </Badge>
  )
}

export { ContractStatusBadge }
