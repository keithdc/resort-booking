/**
 * @file apps/api/src/modules/identity/password-reset.controller.ts
 * @feature identity
 * @dependencies PasswordResetService
 * PUBLIC endpoints behind "Forgot your password?" on the login page. No sign-in is needed (the person cannot sign in).
 */

import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import type { ApiOkBody, PasswordResetDone, PasswordResetPreview, PasswordResetRequested } from '@resort-booking/shared-types';
import { clientIp } from '../../shared/http/client-ip';
import type { RequestWithId } from '../../shared/http/request-id';
import { CompletePasswordResetDto, PreviewPasswordResetDto, RequestPasswordResetDto } from './dto/password-reset.dto';
import { PasswordResetService, type ResetContext } from './password-reset.service';
import { Public } from '../../shared/http/public.decorator';

function contextOf(request: RequestWithId): ResetContext {
  return { ip: clientIp(request), requestId: request.requestId };
}

@Controller('staff/password-reset')
export class PasswordResetController {
  public constructor(private readonly resets: PasswordResetService) {}

  /** "Email me a link." The same answer for every address (no account enumeration). */
  @Post('request')
  @HttpCode(200)
  @Public()
  public async request(@Body() body: RequestPasswordResetDto, @Req() request: RequestWithId): Promise<ApiOkBody<PasswordResetRequested>> {
    return { status: 'ok', data: await this.resets.request(body.email, contextOf(request)) };
  }

  /** Is this link still good, and for which sign-in email (the password rules need it). The token is in the BODY. */
  @Post('preview')
  @HttpCode(200)
  @Public()
  public async preview(@Body() body: PreviewPasswordResetDto, @Req() request: RequestWithId): Promise<ApiOkBody<PasswordResetPreview>> {
    return { status: 'ok', data: await this.resets.preview(body.token, contextOf(request)) };
  }

  /** Chooses the new password with the link. Does not sign anyone in. */
  @Post('complete')
  @HttpCode(200)
  @Public()
  public async complete(@Body() body: CompletePasswordResetDto, @Req() request: RequestWithId): Promise<ApiOkBody<PasswordResetDone>> {
    return { status: 'ok', data: await this.resets.complete(body.token, body.password, contextOf(request)) };
  }
}
