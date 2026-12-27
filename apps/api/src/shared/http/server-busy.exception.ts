/**
 * @file apps/api/src/shared/http/server-busy.exception.ts
 * @shared 503 that tells the client when to retry
 * @dependencies @nestjs/common
 */

import { HttpException, HttpStatus } from '@nestjs/common';

/** The server is working on as much as it safely can. The exception filter turns `retryAfterSeconds` into Retry-After. */
export class ServerBusyException extends HttpException {
  public constructor(public readonly retryAfterSeconds: number) {
    super({ message: 'The service is busy right now. Please try again in a moment.', code: 'SERVER_BUSY' }, HttpStatus.SERVICE_UNAVAILABLE);
  }
}
