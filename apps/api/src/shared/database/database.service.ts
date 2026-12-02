/**
 * @file apps/api/src/shared/database/database.service.ts
 * @shared pg Pool wrapper
 * @dependencies pg, @nestjs/config
 */

import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg';
import { buildRuntimePoolConfig, readDatabaseSettings } from './database-settings';
import { activeUnit, outsideUnit, queryInUnit, runInUnit, unitClient, type UnitStore } from './unit-of-work';

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  private readonly pool: Pool;

  public constructor(config: ConfigService) {
    // Pool size, timeouts and TLS come from the environment (see database-settings.ts); the role the API connects
    // as (and its statement/lock timeouts) comes from DATABASE_URL.
    const settings = readDatabaseSettings({
      DATABASE_URL: config.getOrThrow<string>('DATABASE_URL'),
      DATABASE_SSL: config.get<string>('DATABASE_SSL'),
      DATABASE_POOL_MAX: config.get<string>('DATABASE_POOL_MAX'),
      DATABASE_CONNECTION_TIMEOUT_MS: config.get<string>('DATABASE_CONNECTION_TIMEOUT_MS'),
      DATABASE_IDLE_TIMEOUT_MS: config.get<string>('DATABASE_IDLE_TIMEOUT_MS'),
      DATABASE_STATEMENT_TIMEOUT_MS: config.get<string>('DATABASE_STATEMENT_TIMEOUT_MS'),
      DATABASE_LOCK_TIMEOUT_MS: config.get<string>('DATABASE_LOCK_TIMEOUT_MS'),
      DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS: config.get<string>('DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS'),
      NODE_ENV: config.get<string>('NODE_ENV'),
    });
    this.pool = new Pool(buildRuntimePoolConfig(settings.runtimeUrl, settings));
    // An idle connection that the server drops must not crash the process: log it, the pool opens a new one.
    this.pool.on('error', (error: Error): void => {
      this.logger.error(`Idle database connection failed: ${error.message}`);
    });
  }

  /**
   * Runs a parameterized query.
   */
  public async query<T extends QueryResultRow>(
    text: string,
    params: readonly unknown[] = [],
  ): Promise<QueryResult<T>> {
    const unit = activeUnit();
    if (unit !== null) {
      return (await queryInUnit(unit, text, params)) as QueryResult<T>;
    }
    return this.pool.query<T>(text, [...params]);
  }

  /**
   * Opens a client for a transaction.
   */
  public async withClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    // Inside a unit of work (a staff action and its audit row): the same connection, BEGIN and COMMIT as savepoints.
    const unit = activeUnit();
    if (unit !== null) {
      return fn(unitClient(unit));
    }
    const client = await this.pool.connect();
    try {
      return await fn(client);
    } finally {
      client.release();
    }
  }

  /**
   * Runs `fn` in one transaction: COMMIT when it returns, ROLLBACK when it throws (the error is passed on). Use it when
   * an action and its audit row must be saved together or not at all (docs/13 R6-05).
   */
  public async withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    return this.withClient(async (client): Promise<T> => {
      await client.query('BEGIN');
      try {
        const result = await fn(client);
        await client.query('COMMIT');
        return result;
      } catch (error: unknown) {
        await client.query('ROLLBACK').catch((): void => undefined);
        throw error;
      }
    });
  }

  /**
   * Runs `fn` as ONE transaction for a whole staff action, so every query it makes (through this service) and the audit
   * row written with the client it is given are saved together or not at all. Joins the unit already open, if any.
   * COMMIT when it returns, ROLLBACK when it throws.
   */
  public async runInUnitOfWork<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const open = activeUnit();
    if (open !== null) {
      return fn(open.client);
    }
    const client = await this.pool.connect();
    const store: UnitStore = { client, finished: false, depth: 0 };
    try {
      await client.query('BEGIN');
      try {
        const result = await runInUnit(store, () => fn(client));
        await client.query('COMMIT');
        return result;
      } catch (error: unknown) {
        await client.query('ROLLBACK').catch((): void => undefined);
        throw error;
      }
    } finally {
      store.finished = true;
      client.release();
    }
  }

  /**
   * Runs `fn` outside the open unit of work: saved even if the action later fails. For failed-attempt counters,
   * replay guards and the audit row of a refused action.
   */
  public outsideUnitOfWork<T>(fn: () => Promise<T>): Promise<T> {
    return outsideUnit(fn);
  }

  /**
   * True when Postgres accepts a connection.
   */
  public async ping(): Promise<boolean> {
    try {
      await this.pool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  public async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}
