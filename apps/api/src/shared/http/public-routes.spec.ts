/**
 * @file apps/api/src/shared/http/public-routes.spec.ts
 * @shared Every public (non-staff) route has a rate limit, or a reviewed reason why not (docs/13 R2-14)
 *
 * Reads the controllers' metadata like the tenant isolation suite. A new public route fails here until it carries
 * `@PublicRateLimit(...)` or is added to OTHER_PROTECTION with the protection that stands in front of it.
 */

import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { StaffGuard } from '../../modules/identity/staff.guard';
import { PublicRateLimitGuard } from './public-rate-limit';
import { IS_PUBLIC_KEY } from './public.decorator';

/** Public routes that do not use the shared guard, and what limits them instead. Reviewed by hand. */
const OTHER_PROTECTION: Record<string, string> = {
  'POST /bookings/lookup': 'BookingRateLimiter (per IP and per booking reference)',
  'POST /bookings/cancel': 'BookingRateLimiter',
  'POST /bookings/rebook/availability': 'BookingRateLimiter',
  'POST /bookings/rebook/quote': 'BookingRateLimiter',
  'POST /bookings/rebook': 'BookingRateLimiter',
  'GET /quotes': 'HoldRateLimiter.checkBrowse and PromoRateLimiter',
  'POST /quotes/promo-check': 'HoldRateLimiter.checkBrowse and PromoRateLimiter',
  'GET /search': 'HoldRateLimiter.checkBrowse',
  'GET /properties/:slug/houses/:houseSlug/availability': 'HoldRateLimiter.checkBrowse',
  'GET /properties/:slug/availability': 'HoldRateLimiter.checkBrowse',
  'POST /holds': 'HoldRateLimiter.checkHold (per IP and per email) and the open-hold caps',
  'POST /payments/webhooks/:provider': 'PaymentWebhookService limit per IP, then the signature check',
  'GET /health': 'liveness probe for load balancers: one boolean, must never be throttled into a false "down"',
  'POST /staff/login': 'LoginLimiter (fails closed)',
  'POST /staff/login/two-factor': 'TwoFactorLimiter (fails closed)',
  'POST /staff/logout': 'open item of docs/13 R2-14: a token delete, no data read',
  'GET /staff/register/status': 'no database or Redis access: answers from configuration',
  'POST /staff/register': 'TeamLimiter (per IP) and closed registration in production',
  'POST /staff/invites/preview': 'TeamLimiter and a token shape check (the token is in the body, never in the address)',
  'POST /staff/invites/accept': 'TeamLimiter',
  'POST /staff/password-reset/request': 'PasswordResetLimiter: per network (429) and per address (never changes the answer: no email goes out)',
  'POST /staff/password-reset/preview': 'PasswordResetLimiter (per network) and a token shape check (the token is in the body, never in the address)',
  'POST /staff/password-reset/complete': 'PasswordResetLimiter (per network) and a token shape check',
};

const MODULES_DIR = join(__dirname, '../../modules');

function controllerFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name: string): string[] => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return controllerFiles(path);
    }
    return name.endsWith('.controller.ts') ? [path] : [];
  });
}

function joinPath(...parts: string[]): string {
  return `/${parts.map((part) => part.replace(/^\/+|\/+$/g, '')).filter((part) => part !== '').join('/')}`;
}

function guardsOf(target: object): unknown[] {
  const guards: unknown = Reflect.getMetadata('__guards__', target);
  return Array.isArray(guards) ? (guards as unknown[]) : [];
}

/** key -> whether the route carries the shared limiter, for every route no StaffGuard protects. */
function publicRoutes(): Map<string, boolean> {
  const routes = new Map<string, boolean>();
  for (const file of controllerFiles(MODULES_DIR)) {
    const exported = jest.requireActual<Record<string, unknown>>(file);
    for (const value of Object.values(exported)) {
      if (typeof value !== 'function' || Reflect.getMetadata('path', value) === undefined) {
        continue;
      }
      const prefix = String(Reflect.getMetadata('path', value));
      for (const name of Object.getOwnPropertyNames(value.prototype)) {
        const handler: unknown = (value.prototype as Record<string, unknown>)[name];
        if (typeof handler !== 'function' || Reflect.getMetadata('method', handler) === undefined) {
          continue;
        }
        const guards = [...guardsOf(value), ...guardsOf(handler)];
        if (guards.includes(StaffGuard)) {
          continue;
        }
        const key = `${RequestMethod[Number(Reflect.getMetadata('method', handler))] ?? '?'} ${joinPath(prefix, String(Reflect.getMetadata('path', handler)))}`;
        routes.set(key, guards.includes(PublicRateLimitGuard));
      }
    }
  }
  return routes;
}

describe('public routes and rate limits', () => {
  const routes = publicRoutes();

  it('finds the public routes', () => {
    expect(routes.size).toBeGreaterThan(20);
    expect(routes.get('GET /properties/:slug')).toBe(true);
  });

  it('gives every public route the shared limiter or a reviewed alternative', () => {
    const unprotected = [...routes].filter(([key, limited]) => !limited && OTHER_PROTECTION[key] === undefined).map(([key]) => key);

    expect(unprotected).toEqual([]);
  });

  it('keeps the reviewed table honest: no entry for a route that has the guard or no longer exists', () => {
    const stale = Object.keys(OTHER_PROTECTION).filter((key) => routes.get(key) !== false);

    expect(stale).toEqual([]);
  });

  it.each([
    'POST /holds/:holdId/payment',
    'POST /payments/:paymentId/mock/complete',
    'GET /holds/:id',
    'GET /properties',
    'GET /properties/:slug/houses',
    'GET /properties/:slug/extras',
    'GET /properties/:slug/offers',
    'GET /properties/:slug/request-options',
    'GET /properties/:slug/cancellation-policy',
    'GET /identity/organization',
    'GET /calendar/:file',
  ])('limits %s', (key) => {
    expect(routes.get(key)).toBe(true);
  });
});

interface RouteFacts {
  key: string;
  staff: boolean;
  marked: boolean;
  classMarked: boolean;
}

/** Every route of every controller, with whether it asks for a staff session and whether its method says @Public(). */
function allRoutes(): RouteFacts[] {
  const routes: RouteFacts[] = [];
  for (const file of controllerFiles(MODULES_DIR)) {
    const exported = jest.requireActual<Record<string, unknown>>(file);
    for (const value of Object.values(exported)) {
      if (typeof value !== 'function' || Reflect.getMetadata('path', value) === undefined) {
        continue;
      }
      const prefix = String(Reflect.getMetadata('path', value));
      for (const name of Object.getOwnPropertyNames(value.prototype)) {
        const handler: unknown = (value.prototype as Record<string, unknown>)[name];
        if (typeof handler !== 'function' || Reflect.getMetadata('method', handler) === undefined) {
          continue;
        }
        routes.push({
          key: `${RequestMethod[Number(Reflect.getMetadata('method', handler))] ?? '?'} ${joinPath(prefix, String(Reflect.getMetadata('path', handler)))}`,
          staff: [...guardsOf(value), ...guardsOf(handler)].includes(StaffGuard),
          marked: Reflect.getMetadata(IS_PUBLIC_KEY, handler) === true,
          classMarked: Reflect.getMetadata(IS_PUBLIC_KEY, value) === true,
        });
      }
    }
  }
  return routes;
}

describe('every route is closed unless its method says @Public()', () => {
  const routes = allRoutes();

  it('finds the routes', () => {
    expect(routes.length).toBeGreaterThan(100);
  });

  it('has no route that is neither staff-only nor marked @Public (the default-deny guard would refuse it for everyone)', () => {
    expect(routes.filter((route) => !route.staff && !route.marked).map((route) => route.key)).toEqual([]);
  });

  it('has no route that is both marked @Public and behind the staff guard (one of the two is a mistake)', () => {
    expect(routes.filter((route) => route.staff && route.marked).map((route) => route.key)).toEqual([]);
  });

  it('never marks a whole controller @Public: a staff route added to it later would be open', () => {
    expect(routes.filter((route) => route.classMarked).map((route) => route.key)).toEqual([]);
  });

  it('knows every public /staff route the admin site proxy must let through without a session', () => {
    // If this fails you added or removed a public /staff route: also update classifyRoute in
    // apps/admin/src/shared/server/bff-http.ts (and its test), or the admin site answers 401 before the API sees the call.
    const publicStaff = routes.filter((route) => route.marked && route.key.includes(' /staff/')).map((route) => route.key).sort();
    expect(publicStaff).toEqual([
      'GET /staff/register/status',
      'POST /staff/invites/accept',
      'POST /staff/invites/preview',
      'POST /staff/login',
      'POST /staff/login/two-factor',
      'POST /staff/logout',
      'POST /staff/password-reset/complete',
      'POST /staff/password-reset/preview',
      'POST /staff/password-reset/request',
      'POST /staff/register',
    ]);
  });

  it('lists the same public routes as the rate-limit review above', () => {
    const marked = routes.filter((route) => route.marked).map((route) => route.key).sort();
    expect(marked).toEqual([...publicRoutes().keys()].sort());
  });
});
