/**
 * @file apps/api/src/modules/identity/dto/password-reset.dto.ts
 * @feature identity
 * @dependencies class-validator
 */

import { IsEmail, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { LIMITS } from '../../../shared/validation/limits';

/** The login page's "Forgot your password?" form. */
export class RequestPasswordResetDto {
  @IsEmail()
  @MaxLength(LIMITS.email)
  public email!: string;
}

/** The reset page sends the token in the body, so it never sits in a URL, an access log or a Referer header. */
export class PreviewPasswordResetDto {
  /** 64 hex characters, as issued. Anything else cannot be a token. */
  @IsString()
  @Matches(/^[0-9a-f]{64}$/)
  public token!: string;
}

export class CompletePasswordResetDto extends PreviewPasswordResetDto {
  @IsString()
  @MinLength(1)
  @MaxLength(LIMITS.password)
  public password!: string;
}
