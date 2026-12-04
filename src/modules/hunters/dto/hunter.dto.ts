import {
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Currency } from '../../../common/constants/app.constants';

const WALLET_PATTERN = /^(0\.0\.\d+|0x[a-fA-F0-9]{40})$/;

export class CreateHunterDto {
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

  @IsOptional()
  @IsEnum(Currency)
  preferredPayoutToken?: Currency;
}
