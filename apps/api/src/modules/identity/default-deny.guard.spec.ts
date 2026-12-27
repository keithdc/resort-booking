/**
 * @file apps/api/src/modules/identity/default-deny.guard.spec.ts
 * @feature identity
 * Starts a real HTTP server with a controller that forgot every guard, and shows that it is refused.
 */

import { Controller, Get, Post, UseGuards, type INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { StaffProfile } from '@resort-booking/shared-types';
import { Public } from '../../shared/http/public.decorator';
import { DefaultDenyGuard } from './default-deny.guard';
import { IdentityService } from './identity.service';
import { StaffGuard } from './staff.guard';

const STAFF: StaffProfile = { id: 's1', organizationId: 'o1', fullName: 'Owner', email: 'owner@example.com' };

/** A controller written by someone who forgot to add any guard. */
@Controller('forgot')
class ForgotAGuardController {
  @Get()
  public get(): { secret: string } {
    return { secret: 'private data' };
  }

  @Post()
  public create(): { created: boolean } {
    return { created: true };
  }
}

@Controller('open')
class OpenController {
  @Public()
  @Get()
  public get(): { hello: string } {
    return { hello: 'world' };
  }
}

/** A staff route written the usual way: it names StaffGuard itself as well. */
@Controller('staff-only')
@UseGuards(StaffGuard)
class StaffOnlyController {
  @Get()
  public get(): { ok: boolean } {
    return { ok: true };
  }
}

describe('DefaultDenyGuard (a real server)', () => {
  const staffFromToken = jest.fn<Promise<StaffProfile | null>, [string]>();
  let app: INestApplication;
  let base: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ForgotAGuardController, OpenController, StaffOnlyController],
      providers: [StaffGuard, { provide: IdentityService, useValue: { staffFromToken } }, { provide: APP_GUARD, useClass: DefaultDenyGuard }],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.listen(0, '127.0.0.1');
    base = (await app.getUrl()).replace('[::1]', '127.0.0.1');
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    staffFromToken.mockReset();
    staffFromToken.mockImplementation((token) => Promise.resolve(token === 'valid-session' ? STAFF : null));
  });

  it('refuses a route that has no guard and no @Public(), with no token', async () => {
    const response = await fetch(`${base}/forgot`);

    expect(response.status).toBe(401);
    expect(await response.text()).not.toContain('private data');
  });

  it.each(['', 'nonsense', 'x'.repeat(5_000)])('refuses a bad token (%#)', async (token) => {
    const response = await fetch(`${base}/forgot`, { headers: { 'x-staff-token': token } });

    expect(response.status).toBe(401);
  });

  it('does not accept the token anywhere else: query string, cookie or Authorization header', async () => {
    expect((await fetch(`${base}/forgot?x-staff-token=valid-session`)).status).toBe(401);
    expect((await fetch(`${base}/forgot`, { headers: { cookie: 'staff_token=valid-session' } })).status).toBe(401);
    expect((await fetch(`${base}/forgot`, { headers: { authorization: 'Bearer valid-session' } })).status).toBe(401);
  });

  it('lets a valid session reach a route that forgot its guard (the guard is global)', async () => {
    const response = await fetch(`${base}/forgot`, { headers: { 'x-staff-token': 'valid-session' } });

    expect(response.status).toBe(200);
  });

  it('opens only the route whose method says @Public()', async () => {
    const response = await fetch(`${base}/open`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ hello: 'world' });
    expect((await fetch(`${base}/forgot`)).status).toBe(401);
  });

  it('refuses a write on a closed route too, not only a read', async () => {
    expect((await fetch(`${base}/forgot`, { method: 'POST' })).status).toBe(401);
    expect((await fetch(`${base}/forgot`, { method: 'POST', headers: { 'x-staff-token': 'valid-session' } })).status).toBe(201);
  });

  it('looks the session up once per request when a route also names StaffGuard itself', async () => {
    const response = await fetch(`${base}/staff-only`, { headers: { 'x-staff-token': 'valid-session' } });

    expect(response.status).toBe(200);
    expect(staffFromToken).toHaveBeenCalledTimes(1);
    expect((await fetch(`${base}/staff-only`)).status).toBe(401);
  });
});
