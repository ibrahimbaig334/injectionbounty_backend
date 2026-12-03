import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { PaginationQueryDto } from './pagination-query.dto';
import {
  BountyStatus,
  LedgerEntryType,
  PublicLogType,
  SubmissionStatus,
} from '../constants/app.constants';

export class ListSellersQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

export class ListHuntersQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

export class ListBountiesQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(BountyStatus)
  status?: BountyStatus;

  @IsOptional()
  @IsString()
  @Matches(/^[a-f0-9]{24}$/i)
  sellerId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

export class ListSubmissionsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  @Matches(/^[a-f0-9]{24}$/i)
  bountyId?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-f0-9]{24}$/i)
  hunterId?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-f0-9]{24}$/i)
  sellerId?: string;

  @IsOptional()
  @IsEnum(SubmissionStatus)
  status?: SubmissionStatus;
}

export class ListPublicLogQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(PublicLogType)
  type?: PublicLogType;
}

export class ListLedgerQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(LedgerEntryType)
  type?: LedgerEntryType;
}

export class DemoRunQueryDto {
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  fresh?: boolean;
}

export class EnsLookupParamsDto {
  @IsString()
  @MaxLength(120)
  name!: string;
}
