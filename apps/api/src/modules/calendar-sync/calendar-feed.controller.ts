/**
 * @file apps/api/src/modules/calendar-sync/calendar-feed.controller.ts
 * @feature calendar-sync
 * @dependencies CalendarExportService
 * The public calendar address another site reads: GET /calendar/<stay id>.<signature>.ics. No sign-in: the address itself
 * is the secret (a signature only the server can make). Unknown, malformed, old and wrong addresses all answer the same
 * plain 404. Limited per network, never cached for long, never indexed. The address is a path, and the access log
 * records the route as declared, so the secret never reaches the log.
 */

import { Controller, Get, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import { PublicRateLimit } from '../../shared/http/public-rate-limit';
import { CalendarExportService } from './calendar-export.service';
import { Public } from '../../shared/http/public.decorator';

@Controller()
export class CalendarFeedController {
  public constructor(private readonly exporter: CalendarExportService) {}

  @Get('calendar/:file')
  @PublicRateLimit('calendar')
  @Public()
  public async feed(@Param('file') file: string, @Res() response: Response): Promise<void> {
    const body = await this.exporter.render(file);
    response.setHeader('X-Robots-Tag', 'noindex, nofollow');
    response.setHeader('Referrer-Policy', 'no-referrer');
    if (body === null) {
      response.status(404).type('text/plain').send('Not found');
      return;
    }
    response
      .status(200)
      .set({
        'Content-Type': 'text/calendar; charset=utf-8',
        'Content-Disposition': 'inline; filename="availability.ics"',
        'Cache-Control': 'private, max-age=300',
      })
      .send(body);
  }
}
