/**
 * @file apps/api/src/modules/calendar-sync/dto/add-calendar-link.dto.ts
 * @feature calendar-sync
 * @dependencies class-validator, class-transformer
 */

import type { AddCalendarLinkRequest, CalendarImportSource } from '@resort-booking/shared-types';
import { Transform } from 'class-transformer';
import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';

const trim = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim() : value);

/** A calendar address from another site. The address is read once, saved encrypted, and never sent back. */
export class AddCalendarLinkDto implements AddCalendarLinkRequest {
  /** A short name for the link, for example Airbnb. */
  @IsString()
  @Transform(trim)
  @MinLength(1)
  @MaxLength(60)
  public label!: string;

  @IsIn(['airbnb', 'booking_com', 'other_site'])
  public source!: CalendarImportSource;

  /** The full https address. The service refuses anything that is not a public https calendar. */
  @IsString()
  @Transform(trim)
  @MinLength(12)
  @MaxLength(2000)
  public url!: string;
}
