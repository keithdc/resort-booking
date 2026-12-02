/**
 * @file apps/admin/src/middleware.ts
 * @shared Send unsigned staff to the login page, and set the Content-Security-Policy (per-request nonce)
 * @dependencies @resort-booking/ui/security, public-paths, bff-http (cookie name)
 */

import { buildCsp, checkDemoGate, cspHeaderName, DEMO_GATE_DENIED_HEADERS, generateNonce, originOf, parseOriginList } from '@resort-booking/ui/security';
import { NextResponse, type NextRequest } from 'next/server';
import { isPublicPath } from '@/shared/utils/public-paths';

/**
 * Login, register and invitation pages are public. Everything else in admin needs a session cookie. Every response carries the CSP;
 * the same policy (with the nonce) goes on the request so Next puts the nonce on its own scripts.
 * `CSP_REPORT_ONLY=true` reports violations without blocking.
 */
export function middleware(request: NextRequest): NextResponse {
  // Optional demo password (DEMO_GATE_USER and DEMO_GATE_PASSWORD, docs/20). Off unless both are set.
  if (checkDemoGate(request.headers.get('authorization'), process.env.DEMO_GATE_USER, process.env.DEMO_GATE_PASSWORD) === 'denied') {
    return new NextResponse('Demo access: sign in with the demo user and password.', { status: 401, headers: { ...DEMO_GATE_DENIED_HEADERS } });
  }

  const nonce = generateNonce();
  const headerName = cspHeaderName(process.env.CSP_REPORT_ONLY === 'true');
  const policy = buildCsp({
    nonce,
    // Only an explicit `next dev` run relaxes the policy; any other value keeps the strict one.
    isDevelopment: process.env.NODE_ENV === 'development',
    // The browser only talks to this site (the /api/proxy BFF), never to the API origin, so connect-src needs no API entry.
    apiOrigin: '',
    extraConnectOrigins: [
      ...parseOriginList(process.env.CSP_EXTRA_CONNECT_ORIGINS),
      originOf(process.env.NEXT_PUBLIC_MAP_STYLE_URL),
    ],
  });

  const path = request.nextUrl.pathname;
  const isPublic = isPublicPath(path);
  if (!isPublic && request.cookies.get('staff_token') === undefined) {
    const login = new URL('/login', request.url);
    login.searchParams.set('next', path);
    const redirect = NextResponse.redirect(login);
    redirect.headers.set(headerName, policy);
    return redirect;
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set(headerName, policy);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set(headerName, policy);
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|maplibre/).*)'],
};
