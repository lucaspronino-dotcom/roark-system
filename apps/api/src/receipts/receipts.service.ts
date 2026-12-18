import { BadRequestException, ConflictException, Injectable } from "@nestjs/common"
import { Prisma, Receipt, ReceiptKind, ReceiptOrigin } from "@prisma/client"

import { lockContract } from "../contracts/monthly-services"
import { PrismaService } from "../prisma/prisma.service"
import { CreateReceiptDto } from "./dto/create-receipt.dto"

@Injectable()
export class ReceiptsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll({
    contractId,
    kind,
    personName,
    includeHistorical = false,
  }: {
    contractId?: string
    kind?: ReceiptKind
    personName?: string
    includeHistorical?: boolean
  }) {
    const receipts = await this.prisma.receipt.findMany({
      orderBy: [
        {
          date: "desc",
        },
        {
          number: "desc",
        },
      ],
      where: {
        contractId,
        kind,
        origin: includeHistorical ? undefined : ReceiptOrigin.NATIVE,
        personName: !contractId && personName ? { equals: personName, mode: "insensitive" } : undefined,
      },
    })

    if (kind === ReceiptKind.TENANT_SETTLEMENT && contractId) {
      const ownerReceipts = await this.prisma.receipt.findMany({
        where: {
          contractId,
          kind: ReceiptKind.OWNER_SETTLEMENT,
        },
      })
      const ownerReceiptPeriods = new Set(ownerReceipts.flatMap(getReceiptPeriodKeys))

      return receipts.map((receipt) =>
        toReceiptListItem(receipt, {
          isDeleteBlocked: getReceiptPeriodKeys(receipt).some((periodKey) =>
            ownerReceiptPeriods.has(periodKey),
          ),
        }),
      )
    }

    return receipts.map((receipt) => toReceiptListItem(receipt))
  }

  async getNextNumber() {
    return {
      number: await this.getNextReceiptNumber(),
    }
  }

  async create(createReceiptDto: CreateReceiptDto) {
    if (createReceiptDto.items.length === 0) {
      throw new BadRequestException("No se puede crear un recibo sin conceptos")
    }

    const contract = await this.prisma.contract.findUniqueOrThrow({
      where: { id: createReceiptDto.contractId },
      select: {
        settings: true, folder: true, startDate: true, endDate: true,
        property: { select: { address: true } },
        tenant: { select: { person: { select: { firstName: true, lastName: true } } } },
        owner: { select: { person: { select: { firstName: true, lastName: true } } } },
      },
    })
    const settings = contract.settings as { legacy?: { reconciliationRequired?: boolean } } | null
    if (settings?.legacy?.reconciliationRequired === true) {
      throw new BadRequestException("Revisá saldos y conceptos del contrato importado antes de liquidar")
    }

    const number = createReceiptDto.number ?? (await this.getNextReceiptNumber())
    const snapshot = {
      contract: {
        folder: contract.folder, address: contract.property.address,
        tenant: `${contract.tenant.person.lastName}, ${contract.tenant.person.firstName}`.toLowerCase(),
        owner: `${contract.owner.person.lastName}, ${contract.owner.person.firstName}`.toLowerCase(),
        startDate: formatDate(contract.startDate), end: formatDate(contract.endDate),
      },
      items: createReceiptDto.items.map((item) => ({
        administration: item.administration,
        amount: item.amount,
        ownerAmount: item.ownerAmount,
        conceptId: item.conceptId,
        description: item.description,
        dueDate: item.dueDate,
        penalties: item.penalties,
        total: item.total,
      })),
      total: createReceiptDto.total,
    }

    try {
      const data = {
        balance: createReceiptDto.balance,
        contractId: createReceiptDto.contractId,
        date: parseDate(createReceiptDto.date),
        kind: createReceiptDto.kind,
        number,
        paid: createReceiptDto.paid,
        pdfBase64: createReceiptDto.pdfBase64,
        personName: createReceiptDto.personName,
        snapshot,
        total: createReceiptDto.total,
      }
      const revision = createReceiptDto.monthlyServicesRevision
      const receipt = revision === undefined
        ? await this.prisma.receipt.create({ data })
        : await this.prisma.$transaction(async tx => {
          await lockContract(tx, createReceiptDto.contractId)
          const current = await tx.contract.findUniqueOrThrow({
            where: { id: createReceiptDto.contractId },
            select: { settings: true },
          })
          const currentSettings = current.settings as { monthlyServicesRevision?: number } | null
          if (revision !== (currentSettings?.monthlyServicesRevision ?? 0)) {
            throw new ConflictException("Los importes cambiaron. Volvé a abrir el estado de cuenta antes de emitir.")
          }
          return tx.receipt.create({ data })
        })

      return toReceiptListItem(receipt)
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new ConflictException("Receipt number already exists")
      }

      throw error
    }
  }

  async remove(id: string) {
    const targetReceipt = await this.prisma.receipt.findUnique({
      where: {
        id,
      },
    })

    if (targetReceipt?.origin === ReceiptOrigin.LEGACY) {
      throw new BadRequestException("El histórico importado es de solo lectura")
    }

    if (targetReceipt?.kind === ReceiptKind.TENANT_SETTLEMENT) {
      const targetPeriods = new Set(getReceiptPeriodKeys(targetReceipt))
      const ownerReceipts = await this.prisma.receipt.findMany({
        where: {
          contractId: targetReceipt.contractId,
          kind: ReceiptKind.OWNER_SETTLEMENT,
        },
      })
      const hasOwnerReceipt = ownerReceipts.some(
        (receipt) =>
          getReceiptPeriodKeys(receipt).some((periodKey) =>
            targetPeriods.has(periodKey),
          ),
      )

      if (hasOwnerReceipt) {
        throw new BadRequestException(
          "No se puede borrar el recibo del inquilino porque ya existe la liquidacion del propietario para ese periodo",
        )
      }
    }

    const receipt = await this.prisma.receipt.delete({
      where: {
        id,
      },
    })

    return toReceiptListItem(receipt)
  }

  private async getNextReceiptNumber() {
    const lastReceipt = await this.prisma.receipt.findFirst({
      orderBy: {
        number: "desc",
      },
      select: {
        number: true,
      },
    })

    return (lastReceipt?.number ?? 0) + 1
  }
}

function toReceiptListItem(
  receipt: ReceiptListItem,
  options: { isDeleteBlocked?: boolean } = {},
) {
  return {
    balance: receipt.balance,
    id: receipt.id,
    isHistorical: receipt.origin === ReceiptOrigin.LEGACY,
    cancelled: (receipt.snapshot as { cancelled?: boolean } | null)?.cancelled ?? false,
    personName: receipt.personName,
    isDeleteBlocked: receipt.origin === ReceiptOrigin.LEGACY || (options.isDeleteBlocked ?? false),
    paid: receipt.paid,
    pdfBase64: receipt.pdfBase64,
    receipt: String(receipt.number),
    receiptDate: formatDate(receipt.date),
    snapshot: receipt.snapshot,
    total: receipt.total,
  }
}

function parseDate(value: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return new Date(`${value}T00:00:00.000Z`)
  }

  const [day, month, year] = value.split("/").map(Number)

  return new Date(Date.UTC(year, month - 1, day))
}

function formatDate(date: Date) {
  return new Intl.DateTimeFormat("es-AR", {
    day: "numeric",
    month: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date)
}

export function getReceiptPeriodKeys(receipt: Pick<Receipt, "date" | "origin" | "snapshot">) {
  if (receipt.origin === ReceiptOrigin.LEGACY) return []
  const snapshot = receipt.snapshot as ReceiptSnapshot | null
  const dueDates =
    snapshot?.items
      ?.map((item) => item.dueDate)
      .filter((dueDate): dueDate is string => Boolean(dueDate)) ?? []

  if (dueDates.length > 0) {
    return [...new Set(dueDates.map(getDateTextMonthKey))]
  }

  return [`${receipt.date.getUTCFullYear()}-${receipt.date.getUTCMonth() + 1}`]
}

function getDateTextMonthKey(dateText: string) {
  const [, month, year] = dateText.split("/").map(Number)

  return `${year}-${month}`
}

type ReceiptListItem = Receipt

type ReceiptSnapshot = {
  items?: Array<{
    dueDate?: string
  }>
}
