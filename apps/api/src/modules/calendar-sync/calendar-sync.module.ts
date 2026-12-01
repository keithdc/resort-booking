/**
 * @file apps/api/src/modules/calendar-sync/calendar-sync.module.ts
 * @feature calendar-sync
 * @dependencies IdentityModule
 */

import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module';
import { CalendarExportService } from './calendar-export.service';
import { CalendarFeedController } from './calendar-feed.controller';
import { CalendarFetcher } from './calendar-fetcher';
import { CalendarLinksController } from './calendar-links.controller';
import { CalendarLinksRepository } from './calendar-links.repository';
import { CalendarLinksService } from './calendar-links.service';
import { CalendarSecret } from './calendar-secret';
import { CalendarSyncJob } from './calendar-sync.job';
import { CalendarSyncService } from './calendar-sync.service';

@Module({
  imports: [IdentityModule],
  controllers: [CalendarLinksController, CalendarFeedController],
  providers: [CalendarSecret, CalendarFetcher, CalendarLinksRepository, CalendarSyncService, CalendarLinksService, CalendarExportService, CalendarSyncJob],
  exports: [CalendarLinksRepository],
})
export class CalendarSyncModule {}
