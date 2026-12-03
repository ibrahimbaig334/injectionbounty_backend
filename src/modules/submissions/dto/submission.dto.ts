import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import {
  MAX_POISONED_INPUT_LENGTH,
  MIN_POISONED_INPUT_LENGTH,
} from '../../../common/constants/app.constants';

export class CreateSubmissionDto {
  @IsOptional()
  @IsString()
  @Matches(/^[a-f0-9]{24}$/i)
  hunterId?: string;

  @IsString()
  @MinLength(MIN_POISONED_INPUT_LENGTH)
  @MaxLength(MAX_POISONED_INPUT_LENGTH)
  poisonedInput!: string;

  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  isHuman?: boolean;
}

export class CreatePatchDto {
  @IsString()
  @MinLength(20)
  @MaxLength(8_000)
  systemInstruction!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
