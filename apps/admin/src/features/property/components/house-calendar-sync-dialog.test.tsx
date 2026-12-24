// @vitest-environment jsdom
/**
 * @file apps/admin/src/features/property/components/house-calendar-sync-dialog.test.tsx
 * @feature property
 */

import type { HouseSummary, StayCalendarLink, StayCalendarSync } from '@resort-booking/shared-types';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '@/shared/services/api-client';
import { HouseCalendarSyncDialog } from './house-calendar-sync-dialog';

const api = vi.hoisted(() => ({
  fetchCalendarSync: vi.fn(),
  addCalendarLink: vi.fn(),
  checkCalendarLink: vi.fn(),
  removeCalendarLink: vi.fn(),
  pauseCalendarLink: vi.fn(),
  resumeCalendarLink: vi.fn(),
  renewCalendarExport: vi.fn(),
}));
const role = vi.hoisted(() => ({ isAdmin: true }));

vi.mock('../services/staff-calendar-sync-api', () => api);
vi.mock('@/shared/hooks/use-staff-role', () => ({ useIsAdmin: (): boolean => role.isAdmin }));
vi.mock('@/shared/hooks/use-compact-layout', () => ({ useCompactLayout: (): boolean => false }));

const HOUSE = { id: 'h1', name: 'Lake Chalet' } as HouseSummary;
const GOOD_URL = 'https://www.airbnb.com/calendar/ical/9.ics?s=top-secret-token';

function link(overrides: Partial<StayCalendarLink> = {}): StayCalendarLink {
  return {
    id: 'l1',
    houseId: 'h1',
    label: 'Airbnb',
    source: 'airbnb',
    maskedUrl: 'www.airbnb.com · …oken',
    enabled: true,
    status: 'ok',
    lastSyncedAt: new Date(Date.now() - 5 * 60_000).toISOString(),
    lastAttemptAt: new Date(Date.now() - 5 * 60_000).toISOString(),
    lastError: null,
    rangeCount: 12,
    clashes: [],
    consecutiveFailures: 0,
    ...overrides,
  };
}

function overview(links: StayCalendarLink[], exportFeed: StayCalendarSync['exportFeed'] = { url: 'https://api.example.com/calendar/abc.ics', path: '/calendar/abc.ics' }): StayCalendarSync {
  return { houseId: 'h1', links, exportFeed };
}

const CHECK = { ok: true, ranges: 14, added: 9, moved: 0, released: 0, conflicts: 0, message: null };

function renderDialog(): void {
  render(<HouseCalendarSyncDialog open house={HOUSE} onClose={vi.fn()} />);
}

describe('HouseCalendarSyncDialog', () => {
  beforeEach(() => {
    for (const fn of Object.values(api)) {
      fn.mockReset();
    }
    role.isAdmin = true;
    api.fetchCalendarSync.mockResolvedValue(overview([link()]));
  });
  afterEach(cleanup);

  it('shows each link with its site, a masked address, how it is doing and when it was last read, and never the address', async () => {
    renderDialog();

    const list = await screen.findByRole('list', { name: 'Calendar links' });
    expect(within(list).getByText('Airbnb', { selector: 'p' })).toBeTruthy();
    expect(within(list).getByText('Working')).toBeTruthy();
    expect(within(list).getByText('www.airbnb.com · …oken')).toBeTruthy();
    expect(list.textContent).toContain('Read 5 minutes ago · 12 busy ranges');
    expect(document.body.textContent).not.toContain('top-secret');
  });

  it('says plainly when a link has a problem, and when a booking here clashes with the other site', async () => {
    api.fetchCalendarSync.mockResolvedValue(
      overview([
        link({ id: 'bad', label: 'Booking.com', source: 'booking_com', status: 'problem', lastError: 'The other site did not give the calendar. The link may be wrong, expired or switched off there.', consecutiveFailures: 4 }),
        link({ id: 'clash', clashes: [{ start: '2027-06-01', end: '2027-06-03' }] }),
      ]),
    );
    renderDialog();

    const list = await screen.findByRole('list', { name: 'Calendar links' });
    expect(within(list).getByText('Problem')).toBeTruthy();
    expect(within(list).getByText(/The link may be wrong, expired or switched off there/)).toBeTruthy();
    expect(within(list).getByText(/a booking made here already holds them/)).toBeTruthy();
    expect(list.textContent).toContain('1 Jun → 3 Jun');
  });

  it('tells in plain words what the other sites do: how often Airbnb reads our link, what it blocks, and that Booking.com does not always offer links', async () => {
    renderDialog();
    const facts = await screen.findByRole('list', { name: 'What to know about the other sites' });

    expect(facts.textContent).toContain('about every 3 hours');
    expect(facts.textContent).toContain('Refresh Calendar');
    expect(facts.textContent).toContain('minimum stay, preparation time or advance notice also block this calendar');
    expect(facts.textContent).toContain('Booking.com does not offer calendar links for every property');
  });

  it('says "No links yet" and "Not read yet" for a new stay', async () => {
    api.fetchCalendarSync.mockResolvedValue(overview([]));
    renderDialog();
    expect(await screen.findByText('No links yet.')).toBeTruthy();

    cleanup();
    api.fetchCalendarSync.mockResolvedValue(overview([link({ status: 'never', lastSyncedAt: null, rangeCount: 0 })]));
    renderDialog();
    expect(await screen.findByText('Not read yet', { selector: 'p' })).toBeTruthy();
  });

  describe('adding a link', () => {
    it('names the link after the site, reads it, and tells the result in one sentence; the address is emptied', async () => {
      api.addCalendarLink.mockResolvedValue({ link: link(), check: CHECK });
      renderDialog();
      await screen.findByRole('list', { name: 'Calendar links' });
      expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Airbnb');
      const submit = screen.getByRole('button', { name: 'Add and check' }) as HTMLButtonElement;
      expect(submit.disabled).toBe(true);

      await userEvent.type(screen.getByLabelText('Calendar link'), GOOD_URL);
      expect(submit.disabled).toBe(false);
      await userEvent.click(submit);

      await waitFor(() => expect(api.addCalendarLink).toHaveBeenCalledWith('h1', { label: 'Airbnb', source: 'airbnb', url: GOOD_URL }));
      expect(await screen.findByText('Found 14 busy ranges: 9 new.')).toBeTruthy();
      expect((screen.getByLabelText('Calendar link') as HTMLInputElement).value).toBe('');
    });

    it('renames the link when another site is chosen, but keeps a name the person typed', async () => {
      renderDialog();
      await screen.findByRole('list', { name: 'Calendar links' });
      await userEvent.click(screen.getByLabelText('Site'));
      await userEvent.click(await screen.findByRole('option', { name: 'Booking.com' }));
      expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Booking.com');

      fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'My villa on Booking' } });
      await userEvent.click(screen.getByLabelText('Site'));
      await userEvent.click(await screen.findByRole('option', { name: 'Airbnb' }));
      expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('My villa on Booking');
    });

    it('shows the refusal in plain words and keeps what was typed', async () => {
      api.addCalendarLink.mockRejectedValue(new ApiRequestError('That address leads to a private network, so it cannot be read.', 400, { code: 'CALENDAR_LINK_INVALID' }));
      renderDialog();
      await screen.findByRole('list', { name: 'Calendar links' });
      await userEvent.type(screen.getByLabelText('Calendar link'), 'https://intranet.example.com/calendar.ics');
      await userEvent.click(screen.getByRole('button', { name: 'Add and check' }));

      expect(await screen.findByText('That address leads to a private network, so it cannot be read.')).toBeTruthy();
      expect((screen.getByLabelText('Calendar link') as HTMLInputElement).value).toBe('https://intranet.example.com/calendar.ics');
    });

    it('shows, in the same plain words, that an address is not on the allowed list', async () => {
      api.addCalendarLink.mockRejectedValue(
        new ApiRequestError('This address is not on the allowed list: calendars from that website are not accepted here yet. Ask whoever runs this system to add it.', 400, { code: 'CALENDAR_LINK_INVALID' }),
      );
      renderDialog();
      await screen.findByRole('list', { name: 'Calendar links' });
      await userEvent.type(screen.getByLabelText('Calendar link'), 'https://other-site.example.com/calendar.ics');
      await userEvent.click(screen.getByRole('button', { name: 'Add and check' }));

      expect(await screen.findByText(/This address is not on the allowed list/)).toBeTruthy();
    });
  });

  describe('looking after a link', () => {
    it('reads a link now and says how it went', async () => {
      api.checkCalendarLink.mockResolvedValue({ link: link(), check: { ...CHECK, ranges: 3, added: 0, moved: 1, released: 1, conflicts: 2 } });
      renderDialog();
      await screen.findByRole('list', { name: 'Calendar links' });

      await userEvent.click(screen.getByRole('button', { name: /^Check now/ }));

      expect(api.checkCalendarLink).toHaveBeenCalledWith('l1');
      expect(await screen.findByText(/Found 3 busy ranges: 0 new, 1 changed, 1 freed\. 2 busy ranges clash with bookings made here: check them\./)).toBeTruthy();
    });

    it('asks first, then removes a link and says its nights are free', async () => {
      api.removeCalendarLink.mockResolvedValue(null);
      renderDialog();
      await screen.findByRole('list', { name: 'Calendar links' });

      await userEvent.click(screen.getByRole('button', { name: /^Remove/ }));
      expect(api.removeCalendarLink).not.toHaveBeenCalled();
      const confirm = await screen.findByRole('dialog', { name: 'Remove the Airbnb link?' });
      expect(confirm.textContent).toContain('free again straight away');
      await userEvent.click(within(confirm).getByRole('button', { name: 'Remove link' }));

      await waitFor(() => expect(api.removeCalendarLink).toHaveBeenCalledWith('l1'));
      expect(await screen.findByText('Link removed. Its nights are free again.')).toBeTruthy();
    });

    it('asks first, then pauses a link and says its nights are free and it is no longer read', async () => {
      api.pauseCalendarLink.mockResolvedValue({ link: link({ enabled: false, status: 'paused' }), check: null });
      renderDialog();
      await screen.findByRole('list', { name: 'Calendar links' });

      await userEvent.click(screen.getByRole('button', { name: /^Pause/ }));
      expect(api.pauseCalendarLink).not.toHaveBeenCalled();
      const confirm = await screen.findByRole('dialog', { name: 'Pause the Airbnb link?' });
      expect(confirm.textContent).toContain('free again straight away');
      expect(confirm.textContent).toContain('could then clash');
      await userEvent.click(within(confirm).getByRole('button', { name: 'Pause link' }));

      await waitFor(() => expect(api.pauseCalendarLink).toHaveBeenCalledWith('l1'));
      expect(await screen.findByText('Paused. This calendar is no longer read, and its nights are free again.')).toBeTruthy();
    });

    it('shows a paused link as Paused with Resume instead of Check now, and resumes it with the result of the read', async () => {
      api.fetchCalendarSync.mockResolvedValue(overview([link({ enabled: false, status: 'paused' })]));
      api.resumeCalendarLink.mockResolvedValue({ link: link(), check: CHECK });
      renderDialog();
      await screen.findByRole('list', { name: 'Calendar links' });

      expect(screen.getByText('Paused')).toBeTruthy();
      expect(screen.getByText('Not being read. Its nights are free for bookings here.')).toBeTruthy();
      expect(screen.queryByRole('button', { name: /^Check now/ })).toBeNull();
      expect(screen.queryByRole('button', { name: /^Pause/ })).toBeNull();
      await userEvent.click(screen.getByRole('button', { name: /^Resume/ }));

      await waitFor(() => expect(api.resumeCalendarLink).toHaveBeenCalledWith('l1'));
      expect(await screen.findByText(/Resumed\. Found 14 busy ranges/)).toBeTruthy();
    });

    it('does nothing when the removal is cancelled', async () => {
      renderDialog();
      await screen.findByRole('list', { name: 'Calendar links' });
      await userEvent.click(screen.getByRole('button', { name: /^Remove/ }));
      await userEvent.click(within(await screen.findByRole('dialog', { name: 'Remove the Airbnb link?' })).getByRole('button', { name: 'Cancel' }));
      expect(api.removeCalendarLink).not.toHaveBeenCalled();
    });

    it('shows the wait message when a link was read a moment ago', async () => {
      api.checkCalendarLink.mockRejectedValue(new ApiRequestError('This calendar was read a moment ago. Wait a few seconds and try again.', 429, { code: 'CALENDAR_CHECK_TOO_SOON' }));
      renderDialog();
      await screen.findByRole('list', { name: 'Calendar links' });
      await userEvent.click(screen.getByRole('button', { name: /^Check now/ }));
      expect(await screen.findByText(/read a moment ago/)).toBeTruthy();
    });
  });

  describe('our own calendar', () => {
    it('shows the private link with a copy button, and what it contains', async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
      renderDialog();

      const field = (await screen.findByLabelText('Our calendar link')) as HTMLInputElement;
      expect(field.value).toBe('https://api.example.com/calendar/abc.ics');
      expect(field.readOnly).toBe(true);
      expect(document.body.textContent).toContain('never names or prices');
      await userEvent.click(screen.getByRole('button', { name: 'Copy' }));
      expect(writeText).toHaveBeenCalledWith('https://api.example.com/calendar/abc.ics');
      expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy();
    });

    it('explains what is missing when the public address of the API is not set', async () => {
      api.fetchCalendarSync.mockResolvedValue(overview([], { url: null, path: '/calendar/abc.ics' }));
      renderDialog();
      expect(((await screen.findByLabelText('Our calendar link')) as HTMLInputElement).value).toBe('/calendar/abc.ics');
      expect(screen.getByText(/Put the public address of the API in front of it/)).toBeTruthy();
    });

    it('asks before making a new link, and says the old one stops working', async () => {
      api.renewCalendarExport.mockResolvedValue({ url: 'https://api.example.com/calendar/new.ics', path: '/calendar/new.ics' });
      renderDialog();
      await screen.findByLabelText('Our calendar link');

      await userEvent.click(screen.getByRole('button', { name: 'Make a new link' }));
      expect(api.renewCalendarExport).not.toHaveBeenCalled();
      const confirm = await screen.findByRole('dialog', { name: 'Make a new link for our calendar?' });
      expect(confirm.textContent).toContain('The old link stops working at once');
      await userEvent.click(within(confirm).getByRole('button', { name: 'Make a new link' }));

      await waitFor(() => expect(api.renewCalendarExport).toHaveBeenCalledWith('h1'));
      expect(await screen.findByText(/New link made\. The old one no longer works/)).toBeTruthy();
    });
  });

  describe('for an employee', () => {
    beforeEach(() => {
      role.isAdmin = false;
      api.fetchCalendarSync.mockResolvedValue(overview([link()], null));
    });

    it('can look at how the sync is doing, and nothing else: no add, check, remove, or private link', async () => {
      renderDialog();

      expect(await screen.findByText('You can see how the sync is doing. Only an admin can change it.')).toBeTruthy();
      expect(await screen.findByRole('list', { name: 'Calendar links' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Add and check' })).toBeNull();
      expect(screen.queryByRole('button', { name: /^Check now/ })).toBeNull();
      expect(screen.queryByRole('button', { name: /^Pause/ })).toBeNull();
      expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
      expect(screen.queryByLabelText('Our calendar link')).toBeNull();
      expect(screen.queryByText('Send our bookings to other sites')).toBeNull();
    });
  });

  it('shows why it could not load, with a way to try again', async () => {
    api.fetchCalendarSync.mockRejectedValueOnce(new ApiRequestError('Stay not found', 404, { code: 'HOUSE_NOT_FOUND' })).mockResolvedValueOnce(overview([link()]));
    renderDialog();

    expect(await screen.findByText('Stay not found')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('list', { name: 'Calendar links' })).toBeTruthy();
  });
});
