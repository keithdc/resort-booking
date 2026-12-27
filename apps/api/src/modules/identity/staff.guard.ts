/**
 * @file apps/api/src/modules/identity/staff.guard.ts
 * @feature identity
 * @dependencies IdentityService
 */

import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import type { StaffAccount } from '../../shared/roles/staff-role';
import { IdentityService } from './identity.service';

export interface StaffRequest extends Request {
  staff?: StaffAccount;
}

/** A real token is 64 characters; anything this long is not one and is refused without a lookup. */
const MAX_TOKEN_LENGTH = 512;

@Injectable()
export class StaffGuard implements CanActivate {
  public constructor(private readonly identity: IdentityService) {}

  /**
   * Accepts a staff session token (from /staff/login) and nothing else.
   */
  public async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<StaffRequest>();
    // The global DefaultDenyGuard already checked this request: do not look the session up a second time.
    if (request.staff !== undefined) {
      return true;
    }
    const header = request.header('x-staff-token');
    if (header === undefined || header === '' || header.length > MAX_TOKEN_LENGTH) {
      throw new UnauthorizedException({
        message: 'Staff authentication required',
        code: 'STAFF_UNAUTHORIZED',
      });
    }
    const staff = await this.identity.staffFromToken(header);
    if (staff === null) {
      throw new UnauthorizedException({
        message: 'Staff authentication required',
        code: 'STAFF_UNAUTHORIZED',
      });
    }
    request.staff = staff;
    return true;
  }
}
