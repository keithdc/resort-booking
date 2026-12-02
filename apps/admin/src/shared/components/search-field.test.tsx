// @vitest-environment jsdom
/**
 * @file apps/admin/src/shared/components/search-field.test.tsx
 * @shared Search box of a list
 */

import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SearchField } from './search-field';

function Harness({ onChange }: { onChange?: (value: string) => void }): React.JSX.Element {
  const [value, setValue] = useState('');
  return (
    <SearchField
      label="Search by name or code"
      value={value}
      onChange={(next): void => {
        setValue(next);
        onChange?.(next);
      }}
    />
  );
}

describe('SearchField', () => {
  afterEach(cleanup);

  it('shows no clear button while the box is empty', () => {
    render(<Harness />);

    expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull();
  });

  it('shows the clear button once there is text, and the X empties the box and keeps the cursor in it', async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const box = screen.getByLabelText('Search by name or code') as HTMLInputElement;

    await userEvent.type(box, 'welcome');
    expect(box.value).toBe('welcome');
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));

    expect(box.value).toBe('');
    expect(onChange).toHaveBeenLastCalledWith('');
    expect(document.activeElement).toBe(box);
    expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull();
  });
});
