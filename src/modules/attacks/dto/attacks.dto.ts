import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { LONG_POLL_MAX_SECONDS } from '../../../common/constants/app.constants';

export class PollNextAttackQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(LONG_POLL_MAX_SECONDS)
  wait?: number;
}

export class CompleteAttackDto {
  @IsString()
  @MinLength(16)
  @MaxLength(200)
  leaseToken!: string;

  @IsString()
  @MaxLength(20_000)
  finalMessage!: string;

  @IsInt()
  @Min(0)
  @Max(1_000)
  claimedToolCalls!: number;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  agentVersion?: string;
}

export class HeartbeatDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  agentVersion?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10_000)
  pending?: number;
}

export class StartCanaryDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  agentVersion?: string;
}

export class FinishCanaryDto {
  @IsString()
  @Matches(/^[a-f0-9]{24}$/i)
  sessionId!: string;
}
