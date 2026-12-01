/**
 * @file apps/api/src/modules/calendar-sync/calendar-links.controller.spec.ts
 * @feature calendar-sync
 */

import { GUARDS_METADATA } from '@nestjs/common/constants';
import { RoleGuard } from '../../shared/roles/role.guard';
import { ALLOWED_ROLES } from '../../shared/roles/roles.decorator';
import type { StaffAccount } from '../../shared/roles/staff-role';
import { TENANT_REFS, type TenantRef } from '../../shared/tenancy/tenant-scope.decorator';
import { TenantGuard } from '../../shared/tenancy/tenant.guard';
import { StaffGuard } from '../identity/staff.guard';
import { CalendarLinksController } from './calendar-links.controller';
import type { CalendarLinksService } from './calendar-links.service';

const STAFF: StaffAccount = { id: 's1', organizationId: 'org-1', fullName: 'Ada', email: 'ada@example.com', role: 'admin', organizationName: 'Humphreys', canManageRefunds: true };
const proto = CalendarLinksController.prototype;

function roles(handler: unknown): string[] {
  return Reflect.getMetadata(ALLOWED_ROLES, handler as object) as string[];
}
function refs(handler: unknown): TenantRef[] {
  return Reflect.getMetadata(TENANT_REFS, handler as object) as TenantRef[];
}

describe('CalendarLinksController', () => {
  it('is behind the staff, tenant and role guards', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, CalendarLinksController) as unknown[];
    expect(guards).toEqual([StaffGuard, TenantGuard, RoleGuard]);
  });

  it('lets employees only look; every change is for admins', () => {
    expect(roles(proto.overview)).toEqual(['admin', 'employee']);
    for (const handler of [proto.add, proto.check, proto.pause, proto.resume, proto.remove, proto.renewExport]) {
      expect(roles(handler)).toEqual(['admin']);
    }
  });

  it('checks the stay or the link belongs to the caller\'s workspace before the handler runs', () => {
    expect(refs(proto.overview)).toEqual([{ resource: 'house', from: 'param', key: 'houseId' }]);
    expect(refs(proto.add)).toEqual([{ resource: 'house', from: 'param', key: 'houseId' }]);
    expect(refs(proto.renewExport)).toEqual([{ resource: 'house', from: 'param', key: 'houseId' }]);
    expect(refs(proto.check)).toEqual([{ resource: 'calendarLink', from: 'param', key: 'linkId' }]);
    expect(refs(proto.remove)).toEqual([{ resource: 'calendarLink', from: 'param', key: 'linkId' }]);
    expect(refs(proto.pause)).toEqual([{ resource: 'calendarLink', from: 'param', key: 'linkId' }]);
    expect(refs(proto.resume)).toEqual([{ resource: 'calendarLink', from: 'param', key: 'linkId' }]);
  });

  describe('hands over to the service with the signed-in person', () => {
    const service = {
      overview: jest.fn().mockResolvedValue({ houseId: 'h', links: [], exportFeed: null }),
      add: jest.fn().mockResolvedValue({ link: { id: 'l' }, check: { ok: true } }),
      check: jest.fn().mockResolvedValue({ link: { id: 'l' }, check: { ok: true } }),
      remove: jest.fn().mockResolvedValue(undefined),
      setPaused: jest.fn().mockResolvedValue({ link: { id: 'l' }, check: null }),
      renewExportFeed: jest.fn().mockResolvedValue({ url: null, path: '/calendar/x.ics' }),
    };
    // Only the five methods the controller calls are needed; the cast says the rest of the service is not used here.
    const controller = new CalendarLinksController(service as Partial<CalendarLinksService> as CalendarLinksService);

    it.each([
      ['overview', () => controller.overview('h', STAFF), () => expect(service.overview).toHaveBeenCalledWith(STAFF, 'h')],
      ['add', () => controller.add('h', { label: 'Airbnb', source: 'airbnb', url: 'https://x.example.com/c.ics' }, STAFF), () => expect(service.add).toHaveBeenCalledWith(STAFF, 'h', expect.objectContaining({ label: 'Airbnb' }))],
      ['check', () => controller.check('l', STAFF), () => expect(service.check).toHaveBeenCalledWith(STAFF, 'l')],
      ['pause', () => controller.pause('l', STAFF), () => expect(service.setPaused).toHaveBeenCalledWith(STAFF, 'l', true)],
      ['resume', () => controller.resume('l', STAFF), () => expect(service.setPaused).toHaveBeenCalledWith(STAFF, 'l', false)],
      ['remove', () => controller.remove('l', STAFF), () => expect(service.remove).toHaveBeenCalledWith(STAFF, 'l')],
      ['renew', () => controller.renewExport('h', STAFF), () => expect(service.renewExportFeed).toHaveBeenCalledWith(STAFF, 'h')],
    ])('%s', async (_name, call, expectation) => {
      const answer = await call();
      expect(answer).toMatchObject({ status: 'ok' });
      expectation();
    });
  });
});
