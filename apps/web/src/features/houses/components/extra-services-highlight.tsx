/**
 * @file apps/web/src/features/houses/components/extra-services-highlight.tsx
 * @feature houses
 * @dependencies money — prices come from the API
 */

import RoomServiceOutlinedIcon from '@mui/icons-material/RoomServiceOutlined';
import type { ExtraService } from '@resort-booking/shared-types';
import { alpha, Box, Chip, Stack, Typography } from '@mui/material';
import { formatCents } from '@/shared/utils/money';

interface ExtraServicesHighlightProps {
  extras: readonly ExtraService[];
}

/**
 * The extras the property offers, in a tinted panel so a guest sees them at the booking step: each with its price, or
 * "Ask us if available" for the ones staff confirm by hand. Nothing is shown when the property has none.
 */
export function ExtraServicesHighlight({ extras }: ExtraServicesHighlightProps): React.JSX.Element | null {
  if (extras.length === 0) {
    return null;
  }
  return (
    <Box
      component="section"
      aria-labelledby="extra-services-heading"
      sx={{
        p: 1.5,
        borderRadius: 2,
        border: 1,
        borderColor: (theme) => alpha(theme.palette.secondary.main, 0.5),
        bgcolor: (theme) => alpha(theme.palette.secondary.main, 0.08),
      }}
    >
      <Stack direction="row" spacing={1} alignItems="center">
        <RoomServiceOutlinedIcon color="secondary" aria-hidden />
        <Typography id="extra-services-heading" variant="subtitle1" component="h3" sx={{ fontWeight: 600 }}>
          Extra services
        </Typography>
      </Stack>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 1.5 }}>
        Priced extras can be added after you pay. “Ask us” extras wait for staff to confirm.
      </Typography>
      <Box component="ul" aria-label="Extra services" sx={{ listStyle: 'none', m: 0, p: 0, display: 'grid', gap: 1.25 }}>
        {extras.map((extra): React.JSX.Element => (
          <Box
            component="li"
            key={extra.id}
            sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 1.5 }}
          >
            <Box sx={{ minWidth: 0 }}>
              <Typography sx={{ fontWeight: 500 }}>{extra.name}</Typography>
              {extra.description === '' ? null : (
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                  {extra.description}
                </Typography>
              )}
            </Box>
            {extra.kind === 'instant' ? (
              <Chip size="small" color="primary" label={formatCents(extra.priceCents, extra.currencyCode)} sx={{ flexShrink: 0, fontWeight: 600 }} />
            ) : (
              <Chip size="small" variant="outlined" label="Ask us if available" sx={{ flexShrink: 0 }} />
            )}
          </Box>
        ))}
      </Box>
    </Box>
  );
}
