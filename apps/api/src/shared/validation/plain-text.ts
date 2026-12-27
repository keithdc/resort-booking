/**
 * @file apps/api/src/shared/validation/plain-text.ts
 * @shared Free text written by staff that guests read: printable characters plus newline and tab only
 * @dependencies class-validator
 */

import { registerDecorator, type ValidationOptions } from 'class-validator';

/**
 * True when the text holds only printable characters plus newline and tab. Other control characters (and a bare carriage
 * return) are refused. Checked by character code, so no pattern has to spell the control characters out.
 */
export function hasOnlyPlainTextCharacters(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    const control = code < 32 || code === 127;
    if (control && code !== 10 && code !== 9) {
      return false;
    }
  }
  return true;
}

/** Validation decorator form of hasOnlyPlainTextCharacters. */
export function PlainTextCharacters(options?: ValidationOptions): PropertyDecorator {
  return (target: object, propertyName: string | symbol): void => {
    registerDecorator({
      name: 'plainTextCharacters',
      target: target.constructor,
      propertyName: String(propertyName),
      ...(options === undefined ? {} : { options }),
      validator: { validate: (value: unknown): boolean => typeof value === 'string' && hasOnlyPlainTextCharacters(value) },
    });
  };
}

/** Windows and old Mac line ends become `\n`, and the ends are trimmed: what is stored is what is shown. */
export function normalizePlainText(value: unknown): unknown {
  return typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : value;
}
