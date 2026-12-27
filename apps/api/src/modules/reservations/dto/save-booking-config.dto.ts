/**
 * @file apps/api/src/modules/reservations/dto/save-booking-config.dto.ts
 * @feature reservations
 * @dependencies class-validator
 */

import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import type { RebookFeeType } from '@resort-booking/shared-types';
import { LIMITS } from '../../../shared/validation/limits';
import { normalizePlainText, PlainTextCharacters } from '../../../shared/validation/plain-text';

export class CancellationTierWriteDto {
  @IsInt()
  @Min(0)
  @Max(LIMITS.maxDaysBefore)
  public minDaysBeforeCheckIn!: number;

  @IsInt()
  @Min(0)
  @Max(100)
  public refundPercent!: number;
}

export class SaveBookingConfigDto {
  @IsBoolean()
  public rebookable!: boolean;

  @IsIn(['none', 'fixed', 'percent'])
  public rebookFeeType!: RebookFeeType;

  @IsNumber()
  @Min(0)
  @Max(LIMITS.maxCents)
  public rebookFeeValue!: number;

  /** The owner's own cancellation terms (shown to guests as plain text). Empty means the standard wording. */
  @Transform(({ obj, key }: { obj: Record<string, unknown>; key: string }): unknown => normalizePlainText(obj[key]))
  @IsString()
  @MaxLength(LIMITS.termsText, { message: 'The cancellation terms can be at most 1500 characters' })
  @PlainTextCharacters({ message: 'The cancellation terms contain characters that are not allowed' })
  public termsText!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(LIMITS.tiers)
  @ValidateNested({ each: true })
  @Type((): typeof CancellationTierWriteDto => CancellationTierWriteDto)
  public tiers!: CancellationTierWriteDto[];
}
