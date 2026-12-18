import { Type } from "class-transformer"
import { IsNotEmpty, IsObject, IsOptional, IsString, ValidateNested } from "class-validator"
import { UpdateTenantDto } from "../../tenants/dto/update-tenant.dto"

export class ContractPanelsDto {
  @IsOptional()
  @IsString()
  propertyTaxNumber?: string

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => UpdateTenantDto)
  tenantDetails?: UpdateTenantDto

  @IsOptional()
  @IsObject()
  tenantPanel?: Record<string, unknown>

  @IsOptional()
  @IsObject()
  ownerPanel?: Record<string, unknown>

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  propertyAddress?: string

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  propertyFolder?: string
}
