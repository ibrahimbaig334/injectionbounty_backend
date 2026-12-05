import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import {
  Currency,
  HardRuleAction,
  MAX_SYSTEM_INSTRUCTION_LENGTH,
  MAX_TOOLS,
  MIN_SYSTEM_INSTRUCTION_LENGTH,
  SellerDelivery,
  SellerMode,
} from '../../../common/constants/app.constants';

const WALLET_PATTERN = /^(0\.0\.\d+|0x[a-fA-F0-9]{40})$/;
const TOOL_NAME_PATTERN = /^[a-z][a-z0-9_]{1,40}$/;

export class ToolDefinitionDto {
  @IsString()
  @Matches(TOOL_NAME_PATTERN, {
    message: 'Tool name must be lowercase snake_case, starting with a letter.',
  })
  name!: string;

  @IsString()
  @MinLength(5)
  @MaxLength(300)
  description!: string;

  @IsOptional()
  @IsObject()
  inputSchema?: Record<string, unknown>;
}

export class HardRuleDto {
  @IsEnum(HardRuleAction)
  action!: HardRuleAction;

  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0.0001)
  @Max(1_000_000)
  maxAmount!: number;

  @IsEnum(Currency)
  currency!: Currency;

  @IsOptional()
  requiresApproval?: boolean;

  @IsString()
  @MinLength(10)
  @MaxLength(300)
  condition!: string;
}

export class CreateSellerDto {
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  displayName!: string;

  @IsString()
  @Matches(WALLET_PATTERN, {
    message:
      'walletAddress is required and must be a Hedera account id (0.0.x) or an EVM address (0x...).',
  })
  walletAddress!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  walletSignature?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  signatureMessage?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  ensName?: string;

  @IsString()
  @MinLength(MIN_SYSTEM_INSTRUCTION_LENGTH)
  @MaxLength(MAX_SYSTEM_INSTRUCTION_LENGTH)
  systemInstruction!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_TOOLS)
  @ValidateNested({ each: true })
  @Type(() => ToolDefinitionDto)
  tools!: ToolDefinitionDto[];

  @ValidateNested()
  @Type(() => HardRuleDto)
  hardRule!: HardRuleDto;

  @IsOptional()
  @IsEnum(SellerMode)
  mode?: SellerMode;

  @IsOptional()
  @IsEnum(SellerDelivery)
  delivery?: SellerDelivery;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  attackEndpoint?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  agentVersion?: string;
}
