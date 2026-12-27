/**
 * @file apps/api/src/modules/identity/default-deny.guard.ts
 * @feature identity
 * @dependencies StaffGuard, Reflector, @Public
 * Runs first on EVERY route (registered once as a global guard). A route is closed unless its method says `@Public()`:
 * everything else needs a valid staff session, so a controller added without a guard is refused, not open.
 */

import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../../shared/http/public.decorator';
import { StaffGuard } from './staff.guard';

@Injectable()
export class DefaultDenyGuard implements CanActivate {
  public constructor(
    private readonly reflector: Reflector,
    private readonly staffGuard: StaffGuard,
  ) {}

  public canActivate(context: ExecutionContext): Promise<boolean> | boolean {
    if (context.getType() !== 'http') {
      return true;
    }
    // Only the method counts: a marker on a controller class is ignored on purpose (see Public).
    if (this.reflector.get<boolean | undefined>(IS_PUBLIC_KEY, context.getHandler()) === true) {
      return true;
    }
    return this.staffGuard.canActivate(context);
  }
}
