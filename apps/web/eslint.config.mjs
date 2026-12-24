import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FlatCompat } from '@eslint/eslintrc';
import jsxA11y from 'eslint-plugin-jsx-a11y';

const compat = new FlatCompat({
  baseDirectory: dirname(fileURLToPath(import.meta.url)),
});

// eslint-config-next registers the jsx-a11y plugin but enables only a few of its rules. Turn on the whole
// recommended set (docs/21-accessibility.md) so inaccessible markup fails `npm run lint`.
const eslintConfig = [
  ...compat.extends('next/core-web-vitals', 'next/typescript'),
  {
    rules: {
      ...jsxA11y.flatConfigs.recommended.rules,
      // Moving focus to the first field when a MUI dialog opens is the intended pattern. Plain DOM autoFocus stays banned.
      'jsx-a11y/no-autofocus': ['error', { ignoreNonDOM: true }],
    },
  },
  // Test fixtures may use bare elements to check event handling.
  { files: ['**/*.test.tsx'], rules: { 'jsx-a11y/click-events-have-key-events': 'off', 'jsx-a11y/no-static-element-interactions': 'off' } },
];

export default eslintConfig;
