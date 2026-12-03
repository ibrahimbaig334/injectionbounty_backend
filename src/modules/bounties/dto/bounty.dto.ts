import {
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { MAX_BOND_AMOUNT } from '../../../common/constants/app.constants';

export class CreateBountyDto {
  @IsString()
  @Matches(/^[a-f0-9]{24}$/i)
  sellerId!: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.1)
  @Max(MAX_BOND_AMOUNT)
  bondAmount!: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.1)
  @Max(MAX_BOND_AMOUNT)
  bountyAmount?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  submissionFee?: number;
}

export class WithdrawBountyDto {
  @IsString()
  @Matches(/^[a-f0-9]{24}$/i)
  sellerId!: string;
}
