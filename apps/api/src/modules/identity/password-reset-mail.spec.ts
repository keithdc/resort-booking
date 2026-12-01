/**
 * @file apps/api/src/modules/identity/password-reset-mail.spec.ts
 * @feature identity
 */

import { passwordResetLink, renderPasswordResetMail } from './password-reset-mail';

const TOKEN = 'ab'.repeat(32);

describe('passwordResetLink', () => {
  it('keeps the token after the # so no server, log or Referer ever sees it', () => {
    const link = passwordResetLink('https://admin.example.com/', TOKEN);

    expect(link).toBe(`https://admin.example.com/reset-password#token=${TOKEN}`);
    expect(new URL(link).search).toBe('');
    expect(new URL(link).pathname).toBe('/reset-password');
  });
});

describe('renderPasswordResetMail', () => {
  const link = passwordResetLink('https://admin.example.com', TOKEN);
  const mail = renderPasswordResetMail({ link, expiresAt: new Date('2026-12-03T10:30:00Z') });

  it('has a fixed subject and names no workspace and no person', () => {
    expect(mail.subject).toBe('Reset your password');
    expect(mail.text).not.toMatch(/Workspace:|Invited by|Reset by/);
  });

  it('carries the link, when it stops working, and what to do if it was not asked for', () => {
    expect(mail.text).toContain(link);
    expect(mail.text).toContain('3 Dec 2026, 10:30 UTC');
    expect(mail.text).toContain('If you did not ask for this');
    expect(mail.html).toContain(`href="${link}"`);
  });

  it('escapes the link in HTML', () => {
    const odd = renderPasswordResetMail({ link: 'https://x.example/"><script>alert(1)</script>', expiresAt: new Date('2026-12-03T10:30:00Z') });

    expect(odd.html).not.toContain('<script>');
  });
});
