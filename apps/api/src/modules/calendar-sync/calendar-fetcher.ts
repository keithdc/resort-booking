/**
 * @file apps/api/src/modules/calendar-sync/calendar-fetcher.ts
 * @feature calendar-sync
 * @dependencies safe-fetch, ConfigService
 * The one door to the network for calendar sync. Tests replace this class, so nothing in the module touches the internet
 * in a test.
 */

import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { fetchCalendarText, httpsTransport, resolveHost, validateCalendarUrl } from './safe-fetch';

/** Hosts from CALENDAR_ALLOWED_HOSTS: comma separated, case ignored. Empty means any public https host. */
export function parseAllowedHosts(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter((host) => host !== '');
}

@Injectable()
export class CalendarFetcher {
  private readonly allowedHosts: readonly string[];

  public constructor(config: ConfigService) {
    this.allowedHosts = parseAllowedHosts(config.get<string>('CALENDAR_ALLOWED_HOSTS'));
  }

  /** Throws CalendarFetchError (invalid_link) when the address is not one we would read. Returns its host. */
  public check(url: string): string {
    return validateCalendarUrl(url, this.allowedHosts).hostname;
  }

  /** The calendar text. Throws CalendarFetchError with a plain, address-free message. */
  public fetchText(url: string): Promise<string> {
    return fetchCalendarText(url, { resolve: resolveHost, transport: httpsTransport, allowedHosts: this.allowedHosts });
  }
}
