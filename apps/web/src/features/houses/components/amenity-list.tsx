/**
 * @file apps/web/src/features/houses/components/amenity-list.tsx
 * @feature houses
 * @dependencies none
 */

'use client';

import type { HouseAmenity } from '@resort-booking/shared-types';
import CloseIcon from '@mui/icons-material/Close';
import { Box, Button, Drawer, IconButton, Stack, Typography } from '@mui/material';
import { useState } from 'react';

/** How many amenities a phone shows before "Show all". */
const PHONE_PREVIEW_COUNT = 6;

interface AmenityListProps {
  amenities: readonly HouseAmenity[];
}

interface AmenityRowProps {
  amenity: HouseAmenity;
}

function AmenityRow({ amenity }: AmenityRowProps): React.JSX.Element {
  return (
    <Box component="li" sx={{ listStyle: 'none' }}>
      <Typography>{amenity.name}</Typography>
      {amenity.details !== '' ? (
        <Typography variant="body2" color="text.secondary">
          {amenity.details}
        </Typography>
      ) : null}
    </Box>
  );
}

/**
 * "Included": the whole list from `md`; on a phone the first few, then a "Show all N" button that opens the
 * full list in a bottom sheet. The hiding is CSS, so the server-rendered page never flashes a long list.
 */
export function AmenityList({ amenities }: AmenityListProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const hasMore = amenities.length > PHONE_PREVIEW_COUNT;
  return (
    <Box sx={{ mb: 3 }}>
      <Typography variant="h6" component="h2" gutterBottom>
        Included
      </Typography>
      <Stack component="ul" spacing={1} aria-label="Included" sx={{ m: 0, p: 0 }}>
        {amenities.map((amenity, index): React.JSX.Element => (
          <Box key={amenity.id} component="li" sx={{ listStyle: 'none', ...(index >= PHONE_PREVIEW_COUNT ? { display: { xs: 'none', md: 'block' } } : {}) }}>
            <Typography>{amenity.name}</Typography>
            {amenity.details !== '' ? (
              <Typography variant="body2" color="text.secondary">
                {amenity.details}
              </Typography>
            ) : null}
          </Box>
        ))}
      </Stack>
      {hasMore ? (
        <>
          <Button
            variant="outlined"
            fullWidth
            onClick={(): void => setOpen(true)}
            aria-haspopup="dialog"
            sx={{ display: { xs: 'flex', md: 'none' }, mt: 2, minHeight: 48 }}
          >
            {`Show all ${String(amenities.length)} included`}
          </Button>
          <Drawer
            anchor="bottom"
            open={open}
            onClose={(): void => setOpen(false)}
            slotProps={{ paper: { role: 'dialog', 'aria-modal': true, 'aria-label': 'Everything included', sx: { maxHeight: '85vh', borderTopLeftRadius: 16, borderTopRightRadius: 16 } } }}
          >
            <Box sx={{ p: 2, pb: 'calc(16px + env(safe-area-inset-bottom))' }}>
              <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 1 }}>
                <Typography variant="h6" component="h2">
                  Included
                </Typography>
                <IconButton aria-label="Close" onClick={(): void => setOpen(false)} sx={{ width: 44, height: 44 }}>
                  <CloseIcon aria-hidden />
                </IconButton>
              </Stack>
              <Stack component="ul" spacing={1.5} aria-label="Everything included" sx={{ m: 0, p: 0 }}>
                {amenities.map((amenity): React.JSX.Element => (
                  <AmenityRow key={amenity.id} amenity={amenity} />
                ))}
              </Stack>
            </Box>
          </Drawer>
        </>
      ) : null}
    </Box>
  );
}
