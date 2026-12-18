import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common"
import { ContractStatus, Prisma, ReceiptOrigin } from "@prisma/client"

import { normalizeOptionalDni } from "../common/optional-dni"
import { PrismaService } from "../prisma/prisma.service"
import { ContractPanelsDto } from "./dto/contract-panels.dto"
import { CreateContractDto } from "./dto/create-contract.dto"
import { UpdateContractDto } from "./dto/update-contract.dto"

import { getReceiptPeriodKeys } from "../receipts/receipts.service"
import { applyMonthlyChanges, lockContract, readMonthlyChanges } from "./monthly-services"

const contractInclude = {
  owner: {
    include: {
      person: true,
    },
  },
  property: true,
  tenant: {
    include: {
      person: true,
    },
  },
} satisfies Prisma.ContractInclude

@Injectable()
export class ContractsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll() {
    const contracts = await this.prisma.contract.findMany({
      include: contractInclude,
      orderBy: {
        createdAt: "desc",
      },
    })

    return contracts.map(toContractListItem)
  }

  async findOne(id: string) {
    const contract = await this.prisma.contract.findUnique({
      where: { id },
      include: contractInclude,
    })

    if (!contract) {
      throw new NotFoundException("Contract not found")
    }

    return toContractListItem(contract)
  }

  async create(createContractDto: CreateContractDto) {
    try {
      const contract = await this.prisma.$transaction(async tx => {
        await updateOwnerDetails(tx, createContractDto.ownerId, createContractDto)
        await updateSupplies(tx, createContractDto.propertyId, createContractDto.supplyNumbers)
        await updatePanelRecords(tx, createContractDto.propertyId, createContractDto.tenantId, createContractDto)
        return tx.contract.create({
          data: {
            folder: createContractDto.folder,
            startDate: parseDate(createContractDto.startDate),
            endDate: parseDate(createContractDto.endDate),
            status: createContractDto.status,
            propertyId: createContractDto.propertyId,
            tenantId: createContractDto.tenantId,
            ownerId: createContractDto.ownerId,
            settings: panelSettings(createContractDto.settings, createContractDto),
          },
          include: contractInclude,
        })
      })

      return toContractListItem(contract)
    } catch (error) {
      this.handleKnownRequestError(error)
    }
  }

  async monthlyLocks() {
    const receipts = await this.prisma.receipt.findMany({
      where: { origin: ReceiptOrigin.NATIVE },
      orderBy: { number: "asc" },
      select: { contractId: true, date: true, kind: true, origin: true, snapshot: true },
    })
    const periods: Record<string, Record<string, Record<string, number>>> = {}
    for (const receipt of receipts) {
      const contractPeriods = periods[receipt.contractId] ??= {}
      for (const key of getReceiptPeriodKeys(receipt)) {
        const [year, month] = key.split("-")
        contractPeriods[`${year}-${month.padStart(2, "0")}`] ??= {}
      }
      if (receipt.kind !== "TENANT_SETTLEMENT") continue
      const snapshot = receipt.snapshot as {
        items?: Array<{ conceptId?: string; dueDate?: string; amount?: number; ownerAmount?: number }>
      } | null
      for (const item of snapshot?.items ?? []) {
        const date = item.dueDate?.match(/^\d{1,2}\/(\d{1,2})\/(\d{4})$/)
        if (!date || !item.conceptId || !Number.isFinite(item.amount)) continue
        const period = `${date[2]}-${date[1].padStart(2, "0")}`
        const values = contractPeriods[period]
        if (values) values[item.conceptId] = Math.abs(item.amount || item.ownerAmount || 0)
      }
    }
    return periods
  }

  async updateMonthlyServices(id: string, body: unknown) {
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) {
      throw new BadRequestException("Contrato inválido")
    }
    const { period, changes } = readMonthlyChanges(body)
    return this.prisma.$transaction(async tx => {
      await lockContract(tx, id)
      const contract = await tx.contract.findUnique({ where: { id } })
      if (!contract) throw new NotFoundException("Contrato no encontrado")
      const [year, month] = period.split("-").map(Number)
      const start = new Date(Date.UTC(year, month - 1, 1))
      const end = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999))
      const settings = contract.settings as {
        legacy?: { reconciliationRequired?: boolean }
        processedTenantItems?: string[]
        periods?: { pendingFrom?: string; skipPastPeriods?: boolean }
      } | null
      const cutoff = settings?.periods?.skipPastPeriods
        ? settings.periods.pendingFrom ? parseDate(settings.periods.pendingFrom) : new Date()
        : null
      if (contract.startDate > end || contract.endDate < start ||
          (cutoff && end < cutoff)) {
        throw new ConflictException("El período está fuera de la vigencia administrada")
      }
      if (settings?.legacy?.reconciliationRequired) {
        throw new ConflictException("Revisá saldos y conceptos antes de liquidar")
      }
      const receipts = await tx.receipt.findMany({
        where: { contractId: id, origin: ReceiptOrigin.NATIVE },
        select: { origin: true, snapshot: true, date: true },
      })
      const periodKey = `${year}-${month}`
      if (receipts.some(receipt => getReceiptPeriodKeys(receipt).includes(periodKey)) ||
          settings?.processedTenantItems?.some(key => key.startsWith(`${periodKey}|`))) {
        throw new ConflictException("Ya existe una liquidación emitida para el período")
      }
      const saved = await tx.contract.update({
        where: { id },
        data: { settings: applyMonthlyChanges(contract.settings, period, changes) },
        include: contractInclude,
      })
      return toContractListItem(saved)
    })
  }

  async update(id: string, updateContractDto: UpdateContractDto) {
    await this.findOne(id)

    try {
      const contract = await this.prisma.$transaction(async tx => {
        await lockContract(tx, id)
        const current = await tx.contract.findUniqueOrThrow({ where: { id } })
        await updateOwnerDetails(tx, updateContractDto.ownerId ?? current.ownerId, updateContractDto)
        await updateSupplies(tx, updateContractDto.propertyId ?? current.propertyId, updateContractDto.supplyNumbers)
        await updatePanelRecords(tx, updateContractDto.propertyId ?? current.propertyId,
          updateContractDto.tenantId ?? current.tenantId, updateContractDto)
        const previous = current.settings as Prisma.JsonObject | null
        const settings = updateContractDto.settings === undefined ? undefined : {
          ...updateContractDto.settings,
          monthlyServices: previous?.monthlyServices ?? {},
          monthlyServicesRevision: previous?.monthlyServicesRevision ?? 0,
          ...(previous?.ownerPanel ? { ownerPanel: previous.ownerPanel } : {}),
          ...(previous?.tenantPanel ? { tenantPanel: previous.tenantPanel } : {}),
        }
        return tx.contract.update({
          where: { id },
          data: {
            folder: updateContractDto.folder,
            startDate: updateContractDto.startDate
              ? parseDate(updateContractDto.startDate)
              : undefined,
            endDate: updateContractDto.endDate
              ? parseDate(updateContractDto.endDate)
              : undefined,
            status: updateContractDto.status,
            propertyId: updateContractDto.propertyId,
            tenantId: updateContractDto.tenantId,
            ownerId: updateContractDto.ownerId,
            settings: panelSettings(settings, updateContractDto, previous),
          },
          include: contractInclude,
        })
      })

      return toContractListItem(contract)
    } catch (error) {
      this.handleKnownRequestError(error)
    }
  }

  async remove(id: string) {
    await this.findOne(id)

    const contract = await this.prisma.contract.delete({
      where: { id },
      include: contractInclude,
    })

    return toContractListItem(contract)
  }

  private handleKnownRequestError(error: unknown): never {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2003"
    ) {
      throw new ConflictException("This contract references missing data")
    }

    throw error
  }
}

async function updateOwnerDetails(
  tx: Prisma.TransactionClient,
  ownerId: string,
  { ownerDni, ownerCbu }: UpdateContractDto,
) {
  if (ownerDni === undefined && ownerCbu === undefined) return
  try {
    await tx.owner.update({
      where: { id: ownerId },
      data: {
        ...(ownerDni !== undefined && { person: { update: { dni: normalizeOptionalDni(ownerDni) } } }),
        ...(ownerCbu !== undefined && { transferAliasOrCbu: ownerCbu?.trim() || null }),
      },
    })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ConflictException("El DNI o CUIT ya pertenece a otra persona.")
    }
    throw error
  }
}

function toContractListItem(contract: ContractWithRelations) {
  return {
    id: contract.id,
    folder: contract.property.folder,
    startDate: formatDate(contract.startDate),
    end: formatDate(contract.endDate),
    address: contract.property.address,
    status:
      contract.status === ContractStatus.EXPIRED ? "Vencido" : "Alquiler",
    tenant: formatPersonName(contract.tenant.person),
    owner: formatPersonName(contract.owner.person),
    propertyId: contract.property.id,
    settings: contract.settings,
    supplyNumbers: contract.property.supplyNumbers,
    propertyTaxNumber: contract.property.propertyTaxNumber,
    tenantId: contract.tenant.id,
    ownerId: contract.owner.id,
  }
}

function formatPersonName(person: { firstName: string; lastName: string }) {
  return `${person.lastName}, ${person.firstName}`.toLowerCase()
}

function parseDate(value: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return new Date(`${value}T00:00:00.000Z`)
  }

  const [day, month, year] = value.split("/").map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))

  if (Number.isNaN(date.getTime())) {
    throw new BadRequestException("Invalid date")
  }

  return date
}

function formatDate(date: Date) {
  return new Intl.DateTimeFormat("es-AR", {
    day: "numeric",
    month: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date)
}

type ContractWithRelations = Awaited<
  Prisma.ContractGetPayload<{ include: typeof contractInclude }>
>

async function updateSupplies(
  tx: Prisma.TransactionClient,
  propertyId: string,
  changes?: Record<string, unknown>,
) {
  if (!changes || !Object.keys(changes).length) return
  const patch: Record<string, string> = {}
  for (const [key, value] of Object.entries(changes)) {
    if (!["water", "electricity", "gas"].includes(key) || typeof value !== "string") {
      throw new BadRequestException("Suministro inválido")
    }
    patch[key] = value.trim()
  }
  // Merge only edited services, even when two contracts share the property.
  await tx.$executeRaw`
    UPDATE properties
    SET "supplyNumbers" = "supplyNumbers" || ${JSON.stringify(patch)}::jsonb, "updatedAt" = NOW()
    WHERE id = ${propertyId}::uuid
  `
}

function panelSettings(
  settings: Record<string, unknown> | undefined,
  dto: ContractPanelsDto,
  previous?: Prisma.JsonObject | null,
): Prisma.InputJsonValue | undefined {
  if (!dto.ownerPanel && !dto.tenantPanel) return settings as Prisma.InputJsonValue | undefined
  return {
    ...(settings ?? previous),
    ...(dto.ownerPanel ? { ownerPanel: dto.ownerPanel } : {}),
    ...(dto.tenantPanel ? { tenantPanel: dto.tenantPanel } : {}),
  } as Prisma.InputJsonValue
}

async function updatePanelRecords(
  tx: Prisma.TransactionClient, propertyId: string, tenantId: string, dto: ContractPanelsDto,
) {
  if (dto.propertyAddress || dto.propertyFolder || dto.propertyTaxNumber !== undefined) {
    await tx.property.update({
      where: { id: propertyId },
      data: {
        address: dto.propertyAddress,
        folder: dto.propertyFolder,
        propertyTaxNumber: dto.propertyTaxNumber?.trim(),
      },
    })
  }
  if (!dto.tenantDetails) return
  const { rentalAddress, firstName, lastName, dni, email, phone } = dto.tenantDetails
  try {
    await tx.tenant.update({
      where: { id: tenantId },
      data: {
        rentalAddress,
        person: { update: { firstName, lastName, dni: normalizeOptionalDni(dni), email, phone } },
      },
    })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ConflictException("El DNI ya pertenece a otra persona.")
    }
    throw error
  }
}
