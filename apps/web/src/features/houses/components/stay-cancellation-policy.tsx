/**
 * @file apps/web/src/features/houses/components/stay-cancellation-policy.tsx
 * @feature houses
 * @dependencies stay-quote-context, cancellation-policy section
 */

'use client';

import type { CancellationPolicy } from '@resort-booking/shared-types';
import CloseIcon from '@mui/icons-material/Close';
import { Box, Button, Drawer, IconButton, Stack, Typography } from '@mui/material';
import { useState } from 'react';
import { CancellationPolicySection } from '@/shared/components/cancellation-policy';
import { describeRefundHeadline } from '@/shared/utils/cancellation-policy';
import { useStayQuote } from '../context/stay-quote-context';

interface StayCancellationPolicyProps {
  policy: CancellationPolicy | null;
  currencyCode: string;
}

/**
 * The cancellation section for a stay page. When the checkout is showing a quote, its check-in
 * date turns the refund steps into real deadlines; otherwise the generic ladder is shown.
 * From `md` the whole section sits in the page. On a phone it is one summary line and a button that
 * opens the full terms in a bottom sheet.
 */
export function StayCancellationPolicy({ policy, currencyCode }: StayCancellationPolicyProps): React.JSX.Element {
  const quote = useStayQuote();
  const [policyOpen, setPolicyOpen] = useState(false);
  const checkIn = quote?.checkIn;
  if (policy === null) {
    return <CancellationPolicySection policy={policy} currencyCode={currencyCode} checkIn={checkIn} />;
  }
  const headline = describeRefundHeadline(policy.tiers, checkIn);
  return (
    <>
      <Box sx={{ display: { xs: 'none', md: 'block' } }}>
        <CancellationPolicySection policy={policy} currencyCode={currencyCode} checkIn={checkIn} />
      </Box>
      <Box component="section" aria-label="Cancellation summary" sx={{ display: { xs: 'block', md: 'none' }, mb: 3 }}>
        <Typography variant="h6" component="h2" gutterBottom>
          Cancellation and changes
        </Typography>
        <Typography sx={{ fontWeight: 600, mb: 1 }}>
          {headline ?? 'The refund terms for this property have not been published yet.'}
        </Typography>
        <Button variant="outlined" fullWidth aria-haspopup="dialog" onClick={(): void => setPolicyOpen(true)} sx={{ minHeight: 48 }}>
          See cancellation details
        </Button>
      </Box>
      <Drawer
        anchor="bottom"
        open={policyOpen}
        onClose={(): void => setPolicyOpen(false)}
        sx={{ display: { md: 'none' } }}
        slotProps={{ paper: { role: 'dialog', 'aria-modal': true, 'aria-label': 'Cancellation and changes', sx: { maxHeight: '90vh', borderTopLeftRadius: 16, borderTopRightRadius: 16 } } }}
      >
        <Box sx={{ p: 2, pb: 'calc(16px + env(safe-area-inset-bottom))' }}>
          <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 1 }}>
            <Typography variant="h6" component="h2">
              Cancellation and changes
            </Typography>
            <IconButton aria-label="Close cancellation details" onClick={(): void => setPolicyOpen(false)} sx={{ width: 44, height: 44 }}>
              <CloseIcon aria-hidden />
            </IconButton>
          </Stack>
          <CancellationPolicySection policy={policy} currencyCode={currencyCode} checkIn={checkIn} embedded />
        </Box>
      </Drawer>
    </>
  );
}
