import { getRentIndices } from "./rent-indices"
import { Body, Controller, Delete, Get, Param, Patch, Post } from "@nestjs/common"

import { ContractsService } from "./contracts.service"
import { CreateContractDto } from "./dto/create-contract.dto"
import { UpdateContractDto } from "./dto/update-contract.dto"

@Controller("contracts")
export class ContractsController {
  constructor(private readonly contractsService: ContractsService) {}

  @Get()
  findAll() {
    return this.contractsService.findAll()
  }

  @Get("rent-indices/:type")
  rentIndices(@Param("type") type: string) {
    return getRentIndices(type)
  }

  @Get("monthly-locks")
  monthlyLocks() {
    return this.contractsService.monthlyLocks()
  }

  @Patch(":id/monthly-services")
  updateMonthlyServices(@Param("id") id: string, @Body() body: unknown) {
    return this.contractsService.updateMonthlyServices(id, body)
  }

  @Get(":id")
  findOne(@Param("id") id: string) {
    return this.contractsService.findOne(id)
  }

  @Post()
  create(@Body() createContractDto: CreateContractDto) {
    return this.contractsService.create(createContractDto)
  }

  @Patch(":id")
  update(
    @Param("id") id: string,
    @Body() updateContractDto: UpdateContractDto,
  ) {
    return this.contractsService.update(id, updateContractDto)
  }

  @Delete(":id")
  remove(@Param("id") id: string) {
    return this.contractsService.remove(id)
  }
}
