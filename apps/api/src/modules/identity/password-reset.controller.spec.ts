/**
 * @file apps/api/src/modules/identity/password-reset.controller.spec.ts
 * @feature identity
 */

import 'reflect-metadata';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import type { RequestWithId } from '../../shared/http/request-id';
import { CompletePasswordResetDto, PreviewPasswordResetDto, RequestPasswordResetDto } from './dto/password-reset.dto';
import { PasswordResetController } from './password-reset.controller';

const TOKEN = 'c'.repeat(64);

function request(): RequestWithId {
  return Object.assign(Object.create(null) as RequestWithId, { ip: '203.0.113.7', requestId: 'req-1' });
}

describe('PasswordResetController', () => {
  const service = { request: jest.fn(), preview: jest.fn(), complete: jest.fn() };
  let controller: PasswordResetController;

  beforeEach(() => {
    jest.resetAllMocks();
    controller = new PasswordResetController(service as never);
  });

  it('passes the address and the caller network to the service', async () => {
    service.request.mockResolvedValue({ requested: true });

    await expect(controller.request({ email: 'ada@example.com' }, request())).resolves.toEqual({ status: 'ok', data: { requested: true } });
    expect(service.request).toHaveBeenCalledWith('ada@example.com', { ip: '203.0.113.7', requestId: 'req-1' });
  });

  it('previews and completes with the token from the body', async () => {
    service.preview.mockResolvedValue({ email: 'ada@example.com' });
    service.complete.mockResolvedValue({ reset: true });

    await expect(controller.preview({ token: TOKEN }, request())).resolves.toEqual({ status: 'ok', data: { email: 'ada@example.com' } });
    await expect(controller.complete({ token: TOKEN, password: 'Correct-Horse-9' }, request())).resolves.toEqual({ status: 'ok', data: { reset: true } });
    expect(service.complete).toHaveBeenCalledWith(TOKEN, 'Correct-Horse-9', { ip: '203.0.113.7', requestId: 'req-1' });
  });

  it('has no staff guard: these routes are public on purpose', () => {
    const guards: unknown = Reflect.getMetadata('__guards__', PasswordResetController);
    expect(guards).toBeUndefined();
  });
});

describe('password reset DTOs', () => {
  const accepted = async (type: new () => object, body: object): Promise<boolean> =>
    (await validate(plainToInstance(type, body) as object, { whitelist: true, forbidNonWhitelisted: true })).length === 0;

  it('needs a well-formed address of sensible length', async () => {
    expect(await accepted(RequestPasswordResetDto, { email: 'ada@example.com' })).toBe(true);
    expect(await accepted(RequestPasswordResetDto, { email: 'not-an-email' })).toBe(false);
    expect(await accepted(RequestPasswordResetDto, { email: `${'a'.repeat(300)}@example.com` })).toBe(false);
    expect(await accepted(RequestPasswordResetDto, { email: 'ada@example.com', extra: 1 })).toBe(false);
  });

  it('needs a token of exactly 64 lower-case hex characters', async () => {
    expect(await accepted(PreviewPasswordResetDto, { token: TOKEN })).toBe(true);
    for (const token of ['abc', 'g'.repeat(64), 'C'.repeat(64), `${TOKEN}0`, '../../etc/passwd', 5]) {
      expect(await accepted(PreviewPasswordResetDto, { token })).toBe(false);
    }
  });

  it('needs a password of bounded length with the token', async () => {
    expect(await accepted(CompletePasswordResetDto, { token: TOKEN, password: 'Correct-Horse-9' })).toBe(true);
    expect(await accepted(CompletePasswordResetDto, { token: TOKEN, password: '' })).toBe(false);
    expect(await accepted(CompletePasswordResetDto, { token: TOKEN, password: 'x'.repeat(1000) })).toBe(false);
    expect(await accepted(CompletePasswordResetDto, { token: TOKEN })).toBe(false);
  });
});
