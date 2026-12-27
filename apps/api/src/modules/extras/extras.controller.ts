/**
 * @file apps/api/src/modules/extras/extras.controller.ts
 * @feature extras
 * @dependencies ExtrasService, StaffGuard
 */

import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import type { ApiOkBody, ExtraService, StaffProfile } from '@resort-booking/shared-types';
import { PublicRateLimit } from '../../shared/http/public-rate-limit';
import { StaffGuard } from '../identity/staff.guard';
import { UpsertExtraDto } from './dto/upsert-extra.dto';
import { ExtrasService } from './extras.service';
import { Audited } from '../../shared/audit/audited.decorator';
import { RoleGuard } from '../../shared/roles/role.guard';
import { AllowRoles, RequireRole } from '../../shared/roles/roles.decorator';
import { CurrentStaff } from '../../shared/tenancy/current-staff.decorator';
import { TenantGuard } from '../../shared/tenancy/tenant.guard';
import { TenantScoped } from '../../shared/tenancy/tenant-scope.decorator';
import { Public } from '../../shared/http/public.decorator';

@Controller()
export class ExtrasController {
  public constructor(private readonly extras: ExtrasService) {}

  @Get('properties/:slug/extras')
  @PublicRateLimit('read')
  @Public()
  public async listPublished(@Param('slug') slug: string): Promise<ApiOkBody<ExtraService[]>> {
    return { status: 'ok', data: await this.extras.listPublishedForSlug(slug) };
  }

  @Get('staff/properties/:propertyId/extras')
  @RequireRole('admin')
  @UseGuards(StaffGuard, TenantGuard, RoleGuard)
  @TenantScoped({ resource: 'property', from: 'param', key: 'propertyId' })
  public async list(@Param('propertyId') propertyId: string): Promise<ApiOkBody<ExtraService[]>> {
    return { status: 'ok', data: await this.extras.list(propertyId) };
  }

  /**
   * The extras staff may add to a booking of this property: the published ones, as the guest checkout lists them. Admins
   * and employees both (the list above, with unpublished extras too, is for admins who edit it).
   */
  @Get('staff/properties/:propertyId/booking-extras')
  @AllowRoles('admin', 'employee')
  @UseGuards(StaffGuard, TenantGuard, RoleGuard)
  @TenantScoped({ resource: 'property', from: 'param', key: 'propertyId' })
  public async listForBooking(
    @Param('propertyId') propertyId: string,
    @CurrentStaff() staff: StaffProfile,
  ): Promise<ApiOkBody<ExtraService[]>> {
    return { status: 'ok', data: await this.extras.listForBooking(propertyId, staff.organizationId) };
  }

  /**
   * Creates an extra on that property only.
   */
  @Post('staff/properties/:propertyId/extras')
  @RequireRole('admin')
  @Audited({ action: 'extra.created', targetType: 'extra', targetFromResult: 'id' })
  @UseGuards(StaffGuard, TenantGuard, RoleGuard)
  @TenantScoped({ resource: 'property', from: 'param', key: 'propertyId' })
  public async create(
    @Param('propertyId') propertyId: string,
    @Body() body: UpsertExtraDto,
  ): Promise<ApiOkBody<ExtraService>> {
    return { status: 'ok', data: await this.extras.create(propertyId, body) };
  }

  /**
   * Updates an extra.
   */
  @Patch('staff/extras/:extraId')
  @RequireRole('admin')
  @Audited({ action: 'extra.updated', targetType: 'extra', targetParam: 'extraId' })
  @UseGuards(StaffGuard, TenantGuard, RoleGuard)
  @TenantScoped({ resource: 'extra', from: 'param', key: 'extraId' })
  public async update(
    @Param('extraId') extraId: string,
    @Body() body: UpsertExtraDto,
  ): Promise<ApiOkBody<ExtraService>> {
    return { status: 'ok', data: await this.extras.update(extraId, body) };
  }

  /**
   * Removes an extra from the catalog.
   */
  @Delete('staff/extras/:extraId')
  @RequireRole('admin')
  @Audited({ action: 'extra.deleted', targetType: 'extra', targetParam: 'extraId' })
  @UseGuards(StaffGuard, TenantGuard, RoleGuard)
  @TenantScoped({ resource: 'extra', from: 'param', key: 'extraId' })
  public async remove(@Param('extraId') extraId: string): Promise<ApiOkBody<{ deleted: true }>> {
    await this.extras.delete(extraId);
    return { status: 'ok', data: { deleted: true } };
  }
}
