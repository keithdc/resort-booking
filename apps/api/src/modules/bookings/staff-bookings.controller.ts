/**
 * @file apps/api/src/modules/bookings/staff-bookings.controller.ts
 * @feature bookings
 * @dependencies StaffBookingsService, StaffRefundsService, StaffGuard
 */

import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type {
  ApiOkBody,
  RebookQuote,
  StaffCancelPreview,
  StaffCancelResult,
  StaffChangeResult,
  StaffBookingQuote,
  StaffRefund,
  StaffBookingNote,
  StaffReservation,
} from '@resort-booking/shared-types';
import type { StaffAccount } from '../../shared/roles/staff-role';
import { StaffBookingCreator } from '../inventory/staff-booking-creator';
import { StaffGuard, type StaffRequest } from '../identity/staff.guard';
import { ParseUuidLikePipe } from '../../shared/validation/parse-uuid-like.pipe';
import { MarkRefundPaidDto, StaffCancelDto, StaffChangeDatesDto, StaffChangeQuoteDto } from './dto/staff-actions.dto';
import { StaffBookingQuoteDto, StaffCreateBookingDto } from './dto/staff-create-booking.dto';
import { CreateStaffNoteDto } from './dto/staff-note.dto';
import { ChangeBookingSourceDto } from './dto/staff-source.dto';
import { StaffRefundsQueryDto } from './dto/staff-refunds-query.dto';
import {
  refundActionAuditDetails,
} from './staff-audit-details';
import { StaffBookingsService } from './staff-bookings.service';
import { StaffNotesService } from './staff-notes.service';
import { StaffRefundsService } from './staff-refunds.service';
import { Audited } from '../../shared/audit/audited.decorator';
import { RoleGuard } from '../../shared/roles/role.guard';
import { AllowRoles, RequireMoneyAccess, RequireRole } from '../../shared/roles/roles.decorator';
import { TenantGuard } from '../../shared/tenancy/tenant.guard';
import { TenantScoped } from '../../shared/tenancy/tenant-scope.decorator';

/**
 * Staff actions on guests' bookings and refunds. Every route needs a staff token.
 */
@Controller('staff')
@UseGuards(StaffGuard, TenantGuard, RoleGuard)
export class StaffBookingsController {
  public constructor(
    private readonly bookings: StaffBookingsService,
    private readonly refunds: StaffRefundsService,
    private readonly creator: StaffBookingCreator,
    private readonly notes: StaffNotesService,
  ) {}

  /** What a stay would cost for these dates, and whether they are free. Changes nothing. */
  @Post('reservations/quote')
  @AllowRoles('admin', 'employee')
  @HttpCode(200)
  @TenantScoped({ resource: 'house', from: 'body', key: 'houseId' })
  public async quote(@Body() body: StaffBookingQuoteDto, @Req() request: StaffRequest): Promise<ApiOkBody<StaffBookingQuote>> {
    return { status: 'ok', data: await this.creator.quote(this.staff(request), body) };
  }

  /**
   * Makes a booking for a guest who pays at the property. Confirmed at once, payment pending. Admins and employees
   * both may: it moves no money. StaffBookingCreator writes the audit row (who made it) in the same transaction.
   */
  @Post('reservations')
  @AllowRoles('admin', 'employee')
  @TenantScoped({ resource: 'house', from: 'body', key: 'houseId' })
  public async create(@Body() body: StaffCreateBookingDto, @Req() request: StaffRequest): Promise<ApiOkBody<StaffReservation>> {
    return { status: 'ok', data: await this.creator.create(this.staff(request), body) };
  }

  /**
   * The guest paid at the property: pending becomes paid, once. It records money received, so it needs money access (an
   * admin, or an employee with refund access). StaffBookingsService writes the audit row itself, in the same transaction.
   */
  @Post('reservations/:id/mark-paid')
  @RequireMoneyAccess()
  @HttpCode(200)
  @TenantScoped({ resource: 'booking', from: 'param', key: 'id' })
  public async markBookingPaid(
    @Param('id', ParseUuidLikePipe) id: string,
    @Req() request: StaffRequest,
  ): Promise<ApiOkBody<StaffReservation>> {
    return { status: 'ok', data: await this.bookings.markPaid(this.staff(request), id) };
  }

  /**
   * An admin corrects where a booking came from, inside the same group (see StaffBookingsService.changeSource).
   * The service writes the audit row (`booking.source_changed`) in the same transaction.
   */
  @Patch('reservations/:id/source')
  @RequireRole('admin')
  @HttpCode(200)
  @TenantScoped({ resource: 'booking', from: 'param', key: 'id' })
  public async changeSource(
    @Param('id', ParseUuidLikePipe) id: string,
    @Body() body: ChangeBookingSourceDto,
    @Req() request: StaffRequest,
  ): Promise<ApiOkBody<StaffReservation>> {
    return { status: 'ok', data: await this.bookings.changeSource(this.staff(request), id, body.source) };
  }

  /** The internal staff notes on a booking, newest first. Only staff ever see them. */
  @Get('reservations/:id/notes')
  @AllowRoles('admin', 'employee')
  @TenantScoped({ resource: 'booking', from: 'param', key: 'id' })
  public async listNotes(@Param('id', ParseUuidLikePipe) id: string, @Req() request: StaffRequest): Promise<ApiOkBody<StaffBookingNote[]>> {
    return { status: 'ok', data: await this.notes.list(this.staff(request), id) };
  }

  /** Adds an internal note to a booking. StaffNotesService writes the audit row (who, the length, never the text) in the same transaction. */
  @Post('reservations/:id/notes')
  @AllowRoles('admin', 'employee')
  @TenantScoped({ resource: 'booking', from: 'param', key: 'id' })
  public async addNote(
    @Param('id', ParseUuidLikePipe) id: string,
    @Body() body: CreateStaffNoteDto,
    @Req() request: StaffRequest,
  ): Promise<ApiOkBody<StaffBookingNote>> {
    return { status: 'ok', data: await this.notes.add(this.staff(request), id, body.body) };
  }

  /** Hides a note: an admin any note, an employee only their own. The row stays in the database. StaffNotesService writes the audit row in the same transaction. */
  @Delete('reservations/:id/notes/:noteId')
  @AllowRoles('admin', 'employee')
  @HttpCode(200)
  @TenantScoped({ resource: 'booking', from: 'param', key: 'id' })
  public async removeNote(
    @Param('id', ParseUuidLikePipe) id: string,
    @Param('noteId', ParseUuidLikePipe) noteId: string,
    @Req() request: StaffRequest,
  ): Promise<ApiOkBody<{ removed: true }>> {
    await this.notes.remove(this.staff(request), id, noteId);
    return { status: 'ok', data: { removed: true } };
  }

  /** What cancelling would refund under the booking's saved policy. Changes nothing. */
  @Get('reservations/:id/cancel-preview')
  @AllowRoles('admin', 'employee')
  @TenantScoped({ resource: 'booking', from: 'param', key: 'id' })
  public async cancelPreview(
    @Param('id', ParseUuidLikePipe) id: string,
    @Req() request: StaffRequest,
  ): Promise<ApiOkBody<StaffCancelPreview>> {
    return { status: 'ok', data: await this.bookings.cancelPreview(this.staff(request), id) };
  }

  /** Cancels a booking for the guest and refunds per the chosen reason. StaffBookingsService writes the audit row in the same transaction. */
  @Post('reservations/:id/cancel')
  @AllowRoles('admin', 'employee')
  @HttpCode(200)
  @TenantScoped({ resource: 'booking', from: 'param', key: 'id' })
  public async cancel(
    @Param('id', ParseUuidLikePipe) id: string,
    @Body() body: StaffCancelDto,
    @Req() request: StaffRequest,
  ): Promise<ApiOkBody<StaffCancelResult>> {
    return { status: 'ok', data: await this.bookings.cancel(this.staff(request), id, body) };
  }

  /** What moving the booking to new dates would cost or refund. Changes nothing. */
  @Post('reservations/:id/change-dates/quote')
  @AllowRoles('admin', 'employee')
  @HttpCode(200)
  @TenantScoped({ resource: 'booking', from: 'param', key: 'id' })
  public async changeQuote(
    @Param('id', ParseUuidLikePipe) id: string,
    @Body() body: StaffChangeQuoteDto,
    @Req() request: StaffRequest,
  ): Promise<ApiOkBody<RebookQuote>> {
    return { status: 'ok', data: await this.bookings.changeQuote(this.staff(request), id, body) };
  }

  /** Moves the booking to new dates. RebookService writes the audit row in the same transaction as the swap. */
  @Post('reservations/:id/change-dates')
  @AllowRoles('admin', 'employee')
  @HttpCode(200)
  @TenantScoped({ resource: 'booking', from: 'param', key: 'id' })
  public async changeDates(
    @Param('id', ParseUuidLikePipe) id: string,
    @Body() body: StaffChangeDatesDto,
    @Req() request: StaffRequest,
  ): Promise<ApiOkBody<StaffChangeResult>> {
    return { status: 'ok', data: await this.bookings.changeDates(this.staff(request), id, body) };
  }

  /** Refunds, newest first. By default the ones that still need a person (pending and failed). */
  @Get('refunds')
  @AllowRoles('admin', 'employee')
  @TenantScoped({ resource: 'property', from: 'query', key: 'propertyId', optional: true })
  public async listRefunds(@Query() query: StaffRefundsQueryDto, @Req() request: StaffRequest): Promise<ApiOkBody<StaffRefund[]>> {
    const data = await this.refunds.list(this.staff(request), query.status ?? 'needs_attention', query.propertyId ?? null);
    return { status: 'ok', data };
  }

  /** Asks the payment provider to send a failed refund again. Needs money access (an admin, or an employee with refund access). */
  @Post('refunds/:id/retry')
  @RequireMoneyAccess()
  @Audited({ action: 'refund.retried', targetType: 'refund', targetParam: 'id', atomic: false, details: refundActionAuditDetails })
  @HttpCode(200)
  @TenantScoped({ resource: 'refund', from: 'param', key: 'id' })
  public async retry(@Param('id', ParseUuidLikePipe) id: string, @Req() request: StaffRequest): Promise<ApiOkBody<StaffRefund>> {
    return { status: 'ok', data: await this.refunds.retry(this.staff(request), id) };
  }

  /** Staff sent the money themselves. Needs money access (an admin, or an employee with refund access). StaffRefundsService writes the audit row in the same transaction. */
  @Post('refunds/:id/mark-paid')
  @RequireMoneyAccess()
  @HttpCode(200)
  @TenantScoped({ resource: 'refund', from: 'param', key: 'id' })
  public async markPaid(
    @Param('id', ParseUuidLikePipe) id: string,
    @Body() body: MarkRefundPaidDto,
    @Req() request: StaffRequest,
  ): Promise<ApiOkBody<StaffRefund>> {
    return { status: 'ok', data: await this.refunds.markPaid(this.staff(request), id, body.note) };
  }

  /** The signed-in staff member the guard attached. */
  private staff(request: StaffRequest): StaffAccount {
    const staff = request.staff;
    if (staff === undefined) {
      // The guard always sets it; this only narrows the type.
      throw new Error('Staff profile missing after StaffGuard');
    }
    return staff;
  }
}
