/**
 * @file apps/api/src/modules/calendar-sync/calendar-links.controller.ts
 * @feature calendar-sync
 * @dependencies CalendarLinksService, StaffGuard
 * Staff routes for a stay's calendar sync. Admins add, check, remove and renew; employees may only look (without the private
 * feed address). Each route names its row by id and is tenant-checked before the handler runs (404, never 403). The service
 * writes the audit rows in the same transaction as the change.
 */

import { Body, Controller, Delete, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import type { ApiOkBody, CalendarCheckResult, StayCalendarLink, StayCalendarSync } from '@resort-booking/shared-types';
import { StaffGuard } from '../identity/staff.guard';
import { RoleGuard } from '../../shared/roles/role.guard';
import { AllowRoles, RequireRole } from '../../shared/roles/roles.decorator';
import type { StaffAccount } from '../../shared/roles/staff-role';
import { CurrentStaff } from '../../shared/tenancy/current-staff.decorator';
import { TenantGuard } from '../../shared/tenancy/tenant.guard';
import { TenantScoped } from '../../shared/tenancy/tenant-scope.decorator';
import { AddCalendarLinkDto } from './dto/add-calendar-link.dto';
import { CalendarLinksService } from './calendar-links.service';

@Controller('staff')
@UseGuards(StaffGuard, TenantGuard, RoleGuard)
export class CalendarLinksController {
  public constructor(private readonly calendar: CalendarLinksService) {}

  /** The stay's links with their health, and (admins only) the private address of our own calendar. */
  @Get('houses/:houseId/calendar-sync')
  @AllowRoles('admin', 'employee')
  @TenantScoped({ resource: 'house', from: 'param', key: 'houseId' })
  public async overview(@Param('houseId') houseId: string, @CurrentStaff() staff: StaffAccount): Promise<ApiOkBody<StayCalendarSync>> {
    return { status: 'ok', data: await this.calendar.overview(staff, houseId) };
  }

  /** Adds a link (read once first, saved only if it works) and reads it. */
  @Post('houses/:houseId/calendar-links')
  @RequireRole('admin')
  @TenantScoped({ resource: 'house', from: 'param', key: 'houseId' })
  public async add(
    @Param('houseId') houseId: string,
    @Body() body: AddCalendarLinkDto,
    @CurrentStaff() staff: StaffAccount,
  ): Promise<ApiOkBody<{ link: StayCalendarLink; check: CalendarCheckResult }>> {
    return { status: 'ok', data: await this.calendar.add(staff, houseId, body) };
  }

  /** Reads one link now. */
  @Post('calendar-links/:linkId/check')
  @RequireRole('admin')
  @HttpCode(200)
  @TenantScoped({ resource: 'calendarLink', from: 'param', key: 'linkId' })
  public async check(
    @Param('linkId') linkId: string,
    @CurrentStaff() staff: StaffAccount,
  ): Promise<ApiOkBody<{ link: StayCalendarLink; check: CalendarCheckResult }>> {
    return { status: 'ok', data: await this.calendar.check(staff, linkId) };
  }

  /** Stops reading a link and gives its nights back at once. The address is kept. */
  @Post('calendar-links/:linkId/pause')
  @RequireRole('admin')
  @HttpCode(200)
  @TenantScoped({ resource: 'calendarLink', from: 'param', key: 'linkId' })
  public async pause(
    @Param('linkId') linkId: string,
    @CurrentStaff() staff: StaffAccount,
  ): Promise<ApiOkBody<{ link: StayCalendarLink; check: CalendarCheckResult | null }>> {
    return { status: 'ok', data: await this.calendar.setPaused(staff, linkId, true) };
  }

  /** Starts reading a paused link again, right away. */
  @Post('calendar-links/:linkId/resume')
  @RequireRole('admin')
  @HttpCode(200)
  @TenantScoped({ resource: 'calendarLink', from: 'param', key: 'linkId' })
  public async resume(
    @Param('linkId') linkId: string,
    @CurrentStaff() staff: StaffAccount,
  ): Promise<ApiOkBody<{ link: StayCalendarLink; check: CalendarCheckResult | null }>> {
    return { status: 'ok', data: await this.calendar.setPaused(staff, linkId, false) };
  }

  /** Removes a link and gives its nights back. */
  @Delete('calendar-links/:linkId')
  @RequireRole('admin')
  @TenantScoped({ resource: 'calendarLink', from: 'param', key: 'linkId' })
  public async remove(@Param('linkId') linkId: string, @CurrentStaff() staff: StaffAccount): Promise<ApiOkBody<null>> {
    await this.calendar.remove(staff, linkId);
    return { status: 'ok', data: null };
  }

  /** Makes a new private address for our calendar: the old one stops working at once. */
  @Post('houses/:houseId/calendar-export/renew')
  @RequireRole('admin')
  @HttpCode(200)
  @TenantScoped({ resource: 'house', from: 'param', key: 'houseId' })
  public async renewExport(@Param('houseId') houseId: string, @CurrentStaff() staff: StaffAccount): Promise<ApiOkBody<{ url: string | null; path: string }>> {
    return { status: 'ok', data: await this.calendar.renewExportFeed(staff, houseId) };
  }
}
