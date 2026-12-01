/**
 * @file apps/api/src/modules/calendar-sync/calendar-feed.controller.spec.ts
 * @feature calendar-sync
 */

import type { Response } from 'express';
import { CalendarFeedController } from './calendar-feed.controller';
import type { CalendarExportService } from './calendar-export.service';

function fakeResponse(): { response: Response; headers: Record<string, unknown>; sent: { status: number; type?: string; body?: unknown } } {
  const headers: Record<string, unknown> = {};
  const sent: { status: number; type?: string; body?: unknown } = { status: 0 };
  const chain = {
    setHeader: (name: string, value: unknown): unknown => {
      headers[name] = value;
      return chain;
    },
    status: (code: number): unknown => {
      sent.status = code;
      return chain;
    },
    type: (type: string): unknown => {
      sent.type = type;
      return chain;
    },
    set: (values: Record<string, unknown>): unknown => {
      Object.assign(headers, values);
      return chain;
    },
    send: (body: unknown): unknown => {
      sent.body = body;
      return chain;
    },
  };
  return { response: chain as Partial<Response> as Response, headers, sent };
}

describe('CalendarFeedController', () => {
  const render = jest.fn();
  const controller = new CalendarFeedController({ render } as Partial<CalendarExportService> as CalendarExportService);

  beforeEach(() => render.mockReset());

  it('serves the calendar as text/calendar, briefly cached, never indexed', async () => {
    render.mockResolvedValue('BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n');
    const { response, headers, sent } = fakeResponse();

    await controller.feed('abc.ics', response);

    expect(render).toHaveBeenCalledWith('abc.ics');
    expect(sent).toEqual({ status: 200, body: 'BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n' });
    expect(headers['Content-Type']).toBe('text/calendar; charset=utf-8');
    expect(headers['Cache-Control']).toBe('private, max-age=300');
    expect(headers['X-Robots-Tag']).toBe('noindex, nofollow');
    expect(headers['Referrer-Policy']).toBe('no-referrer');
  });

  it('answers the same plain 404 for anything that is not a live address', async () => {
    render.mockResolvedValue(null);
    const { response, headers, sent } = fakeResponse();

    await controller.feed('nope.ics', response);

    expect(sent).toEqual({ status: 404, type: 'text/plain', body: 'Not found' });
    expect(headers['X-Robots-Tag']).toBe('noindex, nofollow');
    expect(headers['Content-Type']).toBeUndefined();
  });
});
