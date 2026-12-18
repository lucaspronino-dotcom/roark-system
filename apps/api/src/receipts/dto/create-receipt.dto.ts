import {
  IsArray,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
} from "class-validator"
import { ReceiptKind } from "@prisma/client"

class ReceiptItemDto {
  @IsString()
  dueDate!: string

  @IsString()
  description!: string

  @IsNumber()
  amount!: number

  @IsOptional()
  @IsNumber()
  ownerAmount?: number

  @IsOptional()
  @IsString()
  conceptId?: string

  @IsOptional()
  @IsNumber()
  administration?: number

  @IsOptional()
  @IsNumber()
  penalties?: number

  @IsOptional()
  @IsNumber()
  total?: number
}

export class CreateReceiptDto {
  @IsNumber()
  balance!: number

  @IsUUID()
  contractId!: string

  @IsString()
  date!: string

  @IsArray()
  items!: ReceiptItemDto[]

  @IsEnum(ReceiptKind)
  kind!: ReceiptKind

  @IsString()
  personName!: string

  @IsOptional()
  @IsString()
  pdfBase64?: string

  @IsNumber()
  @Min(0)
  total!: number

  @IsNumber()
  @Min(0)
  paid!: number

  @IsOptional()
  @IsNumber()
  number?: number

  @IsOptional()
  @IsInt()
  @Min(0)
  monthlyServicesRevision?: number
}
