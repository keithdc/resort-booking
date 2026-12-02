/**
 * @file apps/api/src/modules/inventory/dto/promo-check.dto.ts
 * @feature inventory
 * @dependencies class-validator
 */

import { IsEmail, IsInt, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { LIMITS } from '../../../shared/validation/limits';
import { UUID_LIKE } from '../../../shared/validation/uuid-like';

/**
 * "May this guest use this code?" asked when the guest presses Apply. A body, not a query string, so the email never
 * ends up in a URL or an access log.
 */
export class PromoCheckDto {
  @Matches(UUID_LIKE)
  public houseId!: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  public checkIn!: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  public checkOut!: string;

  @IsInt()
  @Min(1)
  @Max(50)
  public guestCount!: number;

  @IsString()
  @MinLength(1)
  @MaxLength(40)
  public promoCode!: string;

  @IsEmail()
  @MaxLength(LIMITS.email)
  public bookerEmail!: string;
}
