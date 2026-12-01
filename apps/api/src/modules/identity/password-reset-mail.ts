/**
 * @file apps/api/src/modules/identity/password-reset-mail.ts
 * @feature identity
 * @dependencies team-mail (escapeHtml, formatExpiry)
 * The "forgot your password" email: fixed subject, plain text and plain HTML. Pure functions. It names no workspace and no
 * person (nothing typed by anyone ends up in it), so it cannot carry a second link or a call to action. The link holds the
 * one-time token, so it must never be logged.
 */

import { escapeHtml, formatExpiry, type RenderedMail } from '../team/team-mail';

export interface PasswordResetMailInput {
  /** Full one-time link: `${admin site}/reset-password#token=...`. */
  link: string;
  expiresAt: Date;
}

/**
 * The reset page's address: `${base}/reset-password#token=${token}`. The token sits after the `#`, the fragment, which a
 * browser never sends to a server: not in an access log, a proxy log or a Referer header.
 */
export function passwordResetLink(baseUrl: string, token: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/reset-password#token=${encodeURIComponent(token)}`;
}

export function renderPasswordResetMail(input: PasswordResetMailInput): RenderedMail {
  const subject = 'Reset your password';
  const intro = 'Someone asked to reset the password of the staff account that uses this email address. Use the link below to choose a new password.';
  const note = `The link works once and expires ${formatExpiry(input.expiresAt)} (an hour after it was asked for). Choosing a new password signs you out everywhere.`;
  const ignore = 'If you did not ask for this, you can ignore this email: nothing changes until the link is used, and your password stays as it is.';
  const safety = 'We never ask for your password or a code by email or phone.';

  const text = ['Hello,', '', intro, '', `Choose a new password: ${input.link}`, '', note, ignore, safety, ''].join('\n');
  const html = [
    '<!doctype html>',
    '<html><body style="margin:0;padding:24px;background:#f5f5f5;font-family:Arial,Helvetica,sans-serif;color:#1a1a1a;">',
    '<div style="max-width:520px;margin:0 auto;background:#ffffff;padding:24px;border-radius:8px;">',
    '<p style="margin:0 0 16px;">Hello,</p>',
    `<p style="margin:0 0 16px;">${escapeHtml(intro)}</p>`,
    `<p style="margin:0 0 16px;"><a href="${escapeHtml(input.link)}" style="display:inline-block;padding:10px 18px;background:#1565c0;color:#ffffff;text-decoration:none;border-radius:6px;">Choose a new password</a></p>`,
    `<p style="margin:0 0 16px;font-size:13px;color:#555555;">Or paste this address into your browser:<br>${escapeHtml(input.link)}</p>`,
    `<p style="margin:0 0 8px;font-size:13px;color:#555555;">${escapeHtml(note)}</p>`,
    `<p style="margin:0 0 8px;font-size:13px;color:#555555;">${escapeHtml(ignore)}</p>`,
    `<p style="margin:0;font-size:13px;color:#555555;">${escapeHtml(safety)}</p>`,
    '</div>',
    '</body></html>',
  ].join('\n');
  return { subject, html, text };
}
