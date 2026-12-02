// @vitest-environment jsdom
/**
 * @file apps/web/src/features/houses/components/amenity-list.test.tsx
 * @feature houses
 */

import type { HouseAmenity } from '@resort-booking/shared-types';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { AmenityList } from './amenity-list';

function amenities(count: number): HouseAmenity[] {
  return Array.from({ length: count }, (_, index): HouseAmenity => ({
    id: `a${String(index)}`,
    name: `Amenity ${String(index + 1)}`,
    details: '',
  } as HouseAmenity));
}

describe('AmenityList', () => {
  afterEach(cleanup);

  it('lists a short list with no "Show all" button', () => {
    render(<AmenityList amenities={amenities(4)} />);
    expect(screen.getByText('Amenity 4')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Show all/ })).toBeNull();
  });

  it('opens the whole list in a sheet for a long list', async () => {
    render(<AmenityList amenities={amenities(9)} />);

    await userEvent.click(screen.getByRole('button', { name: 'Show all 9 included' }));

    expect(screen.getByRole('presentation')).toBeTruthy();
    expect(screen.getAllByText('Amenity 9').length).toBeGreaterThan(1);
  });
});
