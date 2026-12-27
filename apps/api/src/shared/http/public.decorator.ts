/**
 * @file apps/api/src/shared/http/public.decorator.ts
 * @shared Marks a route as open to people who are not signed in
 * @dependencies none
 */

import { SetMetadata } from '@nestjs/common';

/** Metadata key the default-deny guard reads. */
export const IS_PUBLIC_KEY = 'resort:isPublic';

/**
 * Opens ONE route to anyone. Every route is closed by default (see DefaultDenyGuard): a route without this marker needs
 * a valid staff session. Put it on the method, never on the class, so a staff route added later is not opened by accident.
 * A public route must also carry `@PublicRateLimit(...)` or an entry in the reviewed table of `public-routes.spec.ts`.
 */
export const Public = (): MethodDecorator => SetMetadata(IS_PUBLIC_KEY, true);
