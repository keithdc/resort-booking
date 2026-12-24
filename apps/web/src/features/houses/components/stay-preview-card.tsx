/**
 * @file apps/web/src/features/houses/components/stay-preview-card.tsx
 * @feature houses
 * @dependencies MUI, responsive utils
 */

'use client';

import CloseIcon from '@mui/icons-material/Close';
import { Box, Button, Drawer, IconButton, Paper, Typography } from '@mui/material';
import NextLink from 'next/link';
import { photoSrcSet } from '@/shared/utils/responsive';
import type { MapPinStayView } from '../utils/map-pins';

interface StayPreviewCardProps {
  /** "sheet": a bottom sheet over the page (phones). "popup": a card the map positions at the stay (desktop). */
  variant: 'sheet' | 'popup';
  stay: MapPinStayView;
  onClose: () => void;
  /** True while the pointer is over the card, so the matching list card stays lit (desktop). */
  onHover: ((hovering: boolean) => void) | undefined;
}

/**
 * What opens when a guest taps a stay's price pill on the map: photo, name, place, capacity, price
 * and a link to the stay. On a phone it slides up from the bottom as a sheet (a dialog, never
 * clipped by the map or the page); on desktop it is a card hanging under the pin, right at the stay's coordinates.
 */
export function StayPreviewCard({ variant, stay, onClose, onHover }: StayPreviewCardProps): React.JSX.Element {
  const phone = variant === 'sheet';

  const photo = (height: number): React.JSX.Element =>
    stay.coverPhotoUrl !== null ? (
      <Box
        component="img"
        src={stay.coverPhotoUrl}
        srcSet={photoSrcSet(stay.coverPhotoUrl)}
        sizes={phone ? '100vw' : '300px'}
        alt=""
        loading="lazy"
        decoding="async"
        sx={{ display: 'block', objectFit: 'cover', width: '100%', height }}
      />
    ) : (
      <Box aria-hidden sx={{ bgcolor: 'action.hover', width: '100%', height }} />
    );

  const details = (
    <>
      <Typography variant="h6" component="h3" sx={{ fontWeight: 600, pr: phone ? 0 : 5 }}>
        {stay.name}
      </Typography>
      <Typography variant="body2" color="text.secondary">
        {stay.city} · Sleeps {stay.capacity}
      </Typography>
      <Typography sx={{ mt: 0.5, color: 'secondary.main', fontWeight: 600 }}>
        {stay.priceLabel}
        {stay.nightsLabel === '' ? '' : ` ${stay.nightsLabel}`}
      </Typography>
    </>
  );

  if (phone) {
    return (
      <Drawer
        anchor="bottom"
        open
        onClose={onClose}
        slotProps={{
          paper: {
            role: 'dialog',
            'aria-modal': true,
            'aria-label': `${stay.name} preview`,
            sx: { maxHeight: '92dvh', borderTopLeftRadius: 16, borderTopRightRadius: 16, overflow: 'hidden', pb: 'env(safe-area-inset-bottom)' },
          },
        }}
      >
        <Box sx={{ position: 'relative', overflowY: 'auto' }}>
          {photo(200)}
          <CloseButton onClose={onClose} />
          <Box sx={{ p: 2 }}>
            {details}
            <Button component={NextLink} href={stay.href} variant="contained" fullWidth sx={{ mt: 2, minHeight: 48 }}>
              View this stay
            </Button>
          </Box>
        </Box>
      </Drawer>
    );
  }

  return (
    <Paper
      component="section"
      aria-label={`${stay.name} preview`}
      elevation={6}
      // The card sits on the map: clicks and drags on it must not reach the map underneath (that would close it).
      onClick={(event): void => event.stopPropagation()}
      onDoubleClick={(event): void => event.stopPropagation()}
      onMouseDown={(event): void => event.stopPropagation()}
      onMouseEnter={(): void => onHover?.(true)}
      onMouseLeave={(): void => onHover?.(false)}
      sx={{ position: 'relative', width: 300, overflow: 'hidden', cursor: 'default' }}
    >
      <Box component={NextLink} href={stay.href} sx={{ display: 'block', color: 'inherit', textDecoration: 'none' }}>
        {photo(160)}
        <Box sx={{ p: 1.5 }}>
          {details}
          <Typography variant="body2" sx={{ color: 'primary.main', fontWeight: 600, mt: 0.5 }}>
            View this stay →
          </Typography>
        </Box>
      </Box>
      <CloseButton onClose={onClose} />
    </Paper>
  );
}

/**
 * A small round close button on the photo. The visible circle is 30px; the tap area stays 44px.
 */
function CloseButton({ onClose }: { onClose: () => void }): React.JSX.Element {
  return (
    <IconButton aria-label="Close preview" onClick={onClose} sx={{ position: 'absolute', top: 0, right: 0, width: 44, height: 44, '&:hover': { bgcolor: 'transparent' } }}>
      <Box
        component="span"
        sx={{ display: 'grid', placeItems: 'center', width: 30, height: 30, borderRadius: '50%', bgcolor: 'background.paper', boxShadow: 1, color: 'text.primary' }}
      >
        <CloseIcon aria-hidden sx={{ fontSize: 18 }} />
      </Box>
    </IconButton>
  );
}
