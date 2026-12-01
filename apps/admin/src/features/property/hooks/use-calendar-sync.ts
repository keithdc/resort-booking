/**
 * @file apps/admin/src/features/property/hooks/use-calendar-sync.ts
 * @feature property
 * @dependencies staff-calendar-sync-api
 */

'use client';

import type { CalendarImportSource, StayCalendarSync } from '@resort-booking/shared-types';
import { useCallback, useEffect, useState } from 'react';
import { ApiRequestError } from '@/shared/services/api-client';
import { addCalendarLink, checkCalendarLink, fetchCalendarSync, pauseCalendarLink, removeCalendarLink, renewCalendarExport, resumeCalendarLink } from '../services/staff-calendar-sync-api';
import { checkSentence, defaultLabelFor } from '../utils/calendar-sync-labels';

export interface AddDraft {
  source: CalendarImportSource;
  label: string;
  url: string;
}

export interface CalendarSyncState {
  sync: StayCalendarSync | null;
  loading: boolean;
  /** Why the screen could not load. */
  loadError: string | null;
  /** The id of the link being read now, or 'add' / 'renew' / a removed link's id while that works. */
  working: string | null;
  /** Problem from the last action (shown next to it). */
  actionError: string | null;
  /** Result of the last action in one sentence. */
  notice: string | null;
  draft: AddDraft;
  setDraft: (patch: Partial<AddDraft>) => void;
  add: () => Promise<void>;
  check: (linkId: string) => Promise<void>;
  pause: (linkId: string) => Promise<void>;
  resume: (linkId: string) => Promise<void>;
  remove: (linkId: string) => Promise<void>;
  renew: () => Promise<void>;
  clearNotice: () => void;
  reload: () => void;
}

function messageOf(error: unknown): string {
  return error instanceof ApiRequestError ? error.message : 'Something went wrong. Please try again.';
}

/** Loads one stay's calendar sync and runs its actions. Nothing is kept after the screen closes. */
export function useCalendarSync(houseId: string | null, open: boolean): CalendarSyncState {
  const [sync, setSync] = useState<StayCalendarSync | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [draft, setDraftState] = useState<AddDraft>({ source: 'airbnb', label: defaultLabelFor('airbnb'), url: '' });
  const [version, setVersion] = useState(0);

  // A new stay or a reopened screen starts clean: no old message, no old list.
  useEffect((): void => {
    setActionError(null);
    setNotice(null);
    setSync(null);
  }, [open, houseId]);

  // Loads the stay (and again after every action; the message of the action stays on screen meanwhile).
  useEffect((): (() => void) => {
    let cancelled = false;
    if (!open || houseId === null) {
      return (): void => undefined;
    }
    setLoading(true);
    setLoadError(null);
    fetchCalendarSync(houseId)
      .then((answer): void => {
        if (!cancelled) {
          setSync(answer);
        }
      })
      .catch((error: unknown): void => {
        if (!cancelled) {
          setLoadError(messageOf(error));
        }
      })
      .finally((): void => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return (): void => {
      cancelled = true;
    };
  }, [open, houseId, version]);

  // A new stay or a reopened screen starts with an empty form.
  useEffect((): void => {
    setDraftState({ source: 'airbnb', label: defaultLabelFor('airbnb'), url: '' });
  }, [open, houseId]);

  const reload = useCallback((): void => setVersion((current) => current + 1), []);

  const setDraft = useCallback((patch: Partial<AddDraft>): void => {
    setDraftState((current) => {
      const next = { ...current, ...patch };
      // Choosing another site renames the link, unless the person already typed their own name.
      if (patch.source !== undefined && patch.label === undefined && (current.label === defaultLabelFor(current.source) || current.label.trim() === '')) {
        next.label = defaultLabelFor(patch.source);
      }
      return next;
    });
    setActionError(null);
  }, []);

  const run = useCallback(async (id: string, action: () => Promise<string | null>): Promise<void> => {
    setWorking(id);
    setActionError(null);
    setNotice(null);
    try {
      setNotice(await action());
      setVersion((current) => current + 1);
    } catch (error: unknown) {
      setActionError(messageOf(error));
    } finally {
      setWorking(null);
    }
  }, []);

  const add = useCallback(async (): Promise<void> => {
    if (houseId === null) {
      return;
    }
    await run('add', async () => {
      const added = await addCalendarLink(houseId, { label: draft.label.trim(), source: draft.source, url: draft.url.trim() });
      setDraftState({ source: draft.source, label: defaultLabelFor(draft.source), url: '' });
      return checkSentence(added.check);
    });
  }, [houseId, draft, run]);

  const check = useCallback((linkId: string): Promise<void> => run(linkId, async () => checkSentence((await checkCalendarLink(linkId)).check)), [run]);

  const pause = useCallback((linkId: string): Promise<void> => run(linkId, async () => {
    await pauseCalendarLink(linkId);
    return 'Paused. This calendar is no longer read, and its nights are free again.';
  }), [run]);

  const resume = useCallback((linkId: string): Promise<void> => run(linkId, async () => {
    const answer = await resumeCalendarLink(linkId);
    return answer.check === null ? 'Resumed.' : `Resumed. ${checkSentence(answer.check)}`;
  }), [run]);

  const remove = useCallback((linkId: string): Promise<void> => run(linkId, async () => {
    await removeCalendarLink(linkId);
    return 'Link removed. Its nights are free again.';
  }), [run]);

  const renew = useCallback(async (): Promise<void> => {
    if (houseId === null) {
      return;
    }
    await run('renew', async () => {
      await renewCalendarExport(houseId);
      return 'New link made. The old one no longer works: paste the new one into every site that reads it.';
    });
  }, [houseId, run]);

  return { sync, loading, loadError, working, actionError, notice, draft, setDraft, add, check, pause, resume, remove, renew, clearNotice: (): void => setNotice(null), reload };
}
