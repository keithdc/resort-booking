/**
 * @file apps/api/src/shared/audit/audit.interceptor.spec.ts
 * @shared @Audited routes write an audit row after success: ids and field NAMES only
 */

import 'reflect-metadata';
import { Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { Test } from '@nestjs/testing';
import { firstValueFrom, of, throwError } from 'rxjs';
import { AuditInterceptor } from './audit.interceptor';
import { DatabaseService } from '../database/database.service';
import { AuditService } from './audit.service';
import { Audited } from './audited.decorator';
import type { AuditActor } from './audit.types';

class Routes {
  @Audited({ action: 'discount.deleted', targetType: 'discount', targetParam: 'discountId' })
  public remove(): void {
    return;
  }

  @Audited({ action: 'discount.created', targetType: 'discount', targetFromResult: 'id' })
  public create(): void {
    return;
  }

  @Audited({ action: 'org.settings_changed', targetType: 'organization', fieldNames: true })
  public settings(): void {
    return;
  }

  @Audited({ action: 'org.settings_changed', targetType: 'organization', changeSet: true })
  public changeSet(): void {
    return;
  }

  @Audited({ action: 'refund.retried', targetType: 'refund', targetParam: 'id', atomic: false })
  public notAtomic(): void {
    return;
  }

  @Audited({
    action: 'refund.retried',
    targetType: 'refund',
    targetParam: 'id',
    details: ({ staff, result }): Record<string, string | boolean> => ({ actorRole: staff.role, ok: typeof result === 'object' }),
  })
  public withDetails(): void {
    return;
  }

  @Audited({
    action: 'refund.retried',
    targetType: 'refund',
    targetParam: 'id',
    fieldNames: true,
    details: (): Record<string, string> => {
      throw new Error('bad builder');
    },
  })
  public brokenDetails(): void {
    return;
  }

  public plain(): void {
    return;
  }
}

const STAFF = { id: 's1', organizationId: 'o1', fullName: 'Ada', email: 'ada@example.com', role: 'admin', organizationName: 'Humphreys', canManageRefunds: true };

function context(handler: () => void, request: Record<string, unknown>): ExecutionContextHost {
  return new ExecutionContextHost([{ staff: STAFF, ip: '203.0.113.7', requestId: 'req-1', params: {}, body: {}, ...request }], Routes, handler);
}

describe('AuditInterceptor', () => {
  const recordBy = jest.fn<Promise<boolean>, [AuditActor, string, Record<string, unknown>]>();
  const recordInTransaction = jest.fn<Promise<void>, [unknown, Record<string, unknown>, string, Record<string, unknown>]>();
  const CLIENT = { name: 'unit-client' };
  const outcome = { committed: 0, rolledBack: 0 };
  // The real unit of work commits when the function returns and rolls back when it throws; this stand-in counts both.
  const runInUnitOfWork = jest.fn(async (fn: (client: unknown) => Promise<unknown>): Promise<unknown> => {
    try {
      const result = await fn(CLIENT);
      outcome.committed += 1;
      return result;
    } catch (error: unknown) {
      outcome.rolledBack += 1;
      throw error;
    }
  });
  let interceptor: AuditInterceptor;

  beforeEach(async () => {
    jest.resetAllMocks();
    outcome.committed = 0;
    outcome.rolledBack = 0;
    recordBy.mockResolvedValue(true);
    recordInTransaction.mockResolvedValue(undefined);
    runInUnitOfWork.mockImplementation(async (fn): Promise<unknown> => {
      try {
        const result = await fn(CLIENT);
        outcome.committed += 1;
        return result;
      } catch (error: unknown) {
        outcome.rolledBack += 1;
        throw error;
      }
    });
    const moduleRef = await Test.createTestingModule({
      providers: [
        AuditInterceptor,
        Reflector,
        { provide: AuditService, useValue: { recordBy, recordInTransaction } },
        { provide: DatabaseService, useValue: { runInUnitOfWork } },
      ],
    }).compile();
    interceptor = moduleRef.get(AuditInterceptor);
  });

  /** The row the interceptor wrote inside the transaction: who, the action, and what it recorded. */
  const written = (): { client: unknown; actor: Record<string, unknown>; action: string; details: Record<string, unknown> } => {
    const call = recordInTransaction.mock.calls[0];
    if (call === undefined) {
      throw new Error('no audit row was written');
    }
    return { client: call[0], actor: call[1], action: call[2], details: call[3] };
  };

  it('writes the row inside the action\'s transaction, naming the target from the route parameter', async () => {
    const next = { handle: () => of({ status: 'ok', data: null }) };

    await firstValueFrom(interceptor.intercept(context(Routes.prototype.remove, { params: { discountId: 'd1' } }), next));

    expect(written()).toEqual({
      client: CLIENT,
      actor: { organizationId: 'o1', staffUserId: 's1', ip: '203.0.113.7', requestId: 'req-1' },
      action: 'discount.deleted',
      details: { targetType: 'discount', targetId: 'd1' },
    });
    expect(outcome).toEqual({ committed: 1, rolledBack: 0 });
    expect(recordBy).not.toHaveBeenCalled();
  });

  it('takes the id of a created row from the response data', async () => {
    const next = { handle: () => of({ status: 'ok', data: { id: 'new-discount', label: 'secret label' } }) };

    await firstValueFrom(interceptor.intercept(context(Routes.prototype.create, {}), next));

    expect(written().details).toEqual({ targetType: 'discount', targetId: 'new-discount' });
  });

  it('records only the NAMES of the body fields, sorted, never their values', async () => {
    const next = { handle: () => of({ status: 'ok', data: {} }) };

    await firstValueFrom(
      interceptor.intercept(context(Routes.prototype.settings, { body: { iban: 'FR76-SECRET', bic: 'AGRIFRPP', name: 'Humphreys' } }), next),
    );

    expect(written().details).toEqual({ targetType: 'organization', metadata: { fields: ['bic', 'iban', 'name'] } });
    expect(JSON.stringify(recordInTransaction.mock.calls)).not.toContain('FR76-SECRET');
  });

  it('takes the metadata of a changeSet route from what the handler found, not from the body\'s field names', async () => {
    const next = { handle: () => of({ status: 'ok', data: null }) };
    const auditChanges = { fields: ['iban'], bankDetailsChanged: true, notice: 'bank_details_changed' };
    // The body carries every field on every save; none of its names may reach the row.
    const body = { name: 'x', iban: 'FR76 SECRET', bic: 'y' };

    await firstValueFrom(interceptor.intercept(context(Routes.prototype.changeSet, { auditChanges, body }), next));

    expect(written().details.metadata).toEqual(auditChanges);
    expect(JSON.stringify(recordInTransaction.mock.calls)).not.toContain('SECRET');
  });

  it('records an empty field list for a changeSet route whose handler named nothing', async () => {
    const next = { handle: () => of({ status: 'ok', data: null }) };

    await firstValueFrom(interceptor.intercept(context(Routes.prototype.changeSet, { body: { name: 'x' } }), next));

    expect(written().details.metadata).toEqual({ fields: [] });
  });

  it('adds the metadata a route\'s details function builds from who acted and the answer', async () => {
    const next = { handle: () => of({ status: 'ok', data: {} }) };

    await firstValueFrom(interceptor.intercept(context(Routes.prototype.withDetails, { params: { id: 'r1' } }), next));

    expect(written().details).toEqual({ targetType: 'refund', targetId: 'r1', metadata: { actorRole: 'admin', ok: true } });
  });

  it('still writes the row (with the field names) when a details function throws', async () => {
    const next = { handle: () => of({ status: 'ok', data: {} }) };

    await firstValueFrom(interceptor.intercept(context(Routes.prototype.brokenDetails, { params: { id: 'r1' }, body: { b: 1, a: 2 } }), next));

    expect(written().details).toEqual({ targetType: 'refund', targetId: 'r1', metadata: { fields: ['a', 'b'] } });
  });

  it('writes no row and rolls the action back when the handler fails: a refused action is not a change', async () => {
    const next = { handle: () => throwError(() => new Error('boom')) };

    await expect(firstValueFrom(interceptor.intercept(context(Routes.prototype.remove, { params: { discountId: 'd1' } }), next))).rejects.toThrow('boom');

    expect(recordInTransaction).not.toHaveBeenCalled();
    expect(outcome).toEqual({ committed: 0, rolledBack: 1 });
  });

  it('ROLLS THE ACTION BACK and fails the request when the audit row cannot be written', async () => {
    recordInTransaction.mockRejectedValue(new Error('audit insert failed'));
    const next = { handle: () => of({ status: 'ok', data: { id: 'x' } }) };

    await expect(firstValueFrom(interceptor.intercept(context(Routes.prototype.create, {}), next))).rejects.toThrow('audit insert failed');

    expect(outcome).toEqual({ committed: 0, rolledBack: 1 });
  });

  it('leaves routes without @Audited alone: no transaction, no row', async () => {
    const next = { handle: () => of('x') };

    await expect(firstValueFrom(interceptor.intercept(context(Routes.prototype.plain, {}), next))).resolves.toBe('x');

    expect(recordInTransaction).not.toHaveBeenCalled();
    expect(recordBy).not.toHaveBeenCalled();
    expect(runInUnitOfWork).not.toHaveBeenCalled();
  });

  it('writes nothing without a signed-in person (the action itself still runs and commits)', async () => {
    const next = { handle: () => of('x') };

    await firstValueFrom(interceptor.intercept(context(Routes.prototype.remove, { staff: undefined, params: { discountId: 'd1' } }), next));

    expect(recordInTransaction).not.toHaveBeenCalled();
  });

  describe('a route marked atomic: false (it waits for something outside the database)', () => {
    it('writes the row after success, outside any transaction, and never blocks the response', async () => {
      recordBy.mockRejectedValue(new Error('db down'));
      const next = { handle: () => of({ status: 'ok', data: { ok: true } }) };

      await expect(firstValueFrom(interceptor.intercept(context(Routes.prototype.notAtomic, { params: { id: 'r1' } }), next))).resolves.toEqual({
        status: 'ok',
        data: { ok: true },
      });

      expect(recordBy).toHaveBeenCalledWith(
        { organizationId: 'o1', staffUserId: 's1', ip: '203.0.113.7', requestId: 'req-1' },
        'refund.retried',
        { targetType: 'refund', targetId: 'r1' },
      );
      expect(runInUnitOfWork).not.toHaveBeenCalled();
    });
  });
});
