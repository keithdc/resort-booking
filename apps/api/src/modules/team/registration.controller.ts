/**
 * @file apps/api/src/modules/team/registration.controller.ts
 * @feature team
 * @dependencies TeamService
 * PUBLIC endpoints: registering a workspace and using an invitation link. Everything else about staff needs a session.
 */

import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import type { ApiOkBody } from '@resort-booking/shared-types';
import { clientIp } from '../../shared/http/client-ip';
import type { RequestWithId } from '../../shared/http/request-id';
import type { StaffSessionResult } from '../../shared/roles/staff-role';
import { AcceptInviteDto } from './dto/accept-invite.dto';
import { PreviewInviteDto } from './dto/preview-invite.dto';
import { RegisterDto } from './dto/register.dto';
import { TeamService, type PublicContext } from './team.service';
import type { InvitePreview, RegistrationStatus } from './team.types';
import { Public } from '../../shared/http/public.decorator';

function contextOf(request: RequestWithId): PublicContext {
  return { ip: clientIp(request), requestId: request.requestId };
}

@Controller('staff')
export class RegistrationController {
  public constructor(private readonly team: TeamService) {}

  /**
   * Can a new workspace be registered here? The admin app hides the "Create an account" link when not.
   */
  @Get('register/status')
  @Public()
  public status(): ApiOkBody<RegistrationStatus> {
    return { status: 'ok', data: this.team.status() };
  }

  /**
   * Creates a workspace and its first admin, and signs them in.
   */
  @Post('register')
  @Public()
  public async register(@Body() body: RegisterDto, @Req() request: RequestWithId): Promise<ApiOkBody<StaffSessionResult>> {
    return { status: 'ok', data: await this.team.register(body, contextOf(request)) };
  }

  /**
   * What the invitation page shows. The token is in the BODY (the link keeps it after a `#`, which no server or Referer
   * header ever sees). The same 404 for an unknown, used, revoked or expired link.
   */
  @Post('invites/preview')
  @Public()
  public async previewByBody(@Body() body: PreviewInviteDto, @Req() request: RequestWithId): Promise<ApiOkBody<InvitePreview>> {
    return { status: 'ok', data: await this.team.preview(body.token, contextOf(request)) };
  }

  /**
   * Uses the link: choose a password and sign in.
   */
  @Post('invites/accept')
  @Public()
  public async accept(@Body() body: AcceptInviteDto, @Req() request: RequestWithId): Promise<ApiOkBody<StaffSessionResult>> {
    return { status: 'ok', data: await this.team.accept(body, contextOf(request)) };
  }
}
