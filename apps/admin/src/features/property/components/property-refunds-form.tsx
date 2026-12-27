/**
 * @file apps/admin/src/features/property/components/property-refunds-form.tsx
 * @feature property
 * @dependencies staff-property-api — percents come from the API
 */

'use client';

import type { CancellationTierWrite, PropertyBookingConfig, RebookFeeType } from '@resort-booking/shared-types';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import {
  Alert,
  Box,
  Button,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Select,
  Snackbar,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import { useState } from 'react';
import { ApiRequestError } from '@/shared/services/api-client';
import { savePropertyBookingConfig } from '../services/staff-property-api';

interface PropertyRefundsFormProps {
  propertyId: string;
  initial: PropertyBookingConfig;
}

/** A tier as typed: text, so Backspace can empty a field. Converted to numbers on save. */
interface TierDraft {
  minDaysBeforeCheckIn: string;
  refundPercent: string;
}

interface FormState {
  rebookable: boolean;
  rebookFeeType: RebookFeeType;
  rebookFeeValue: string;
  termsText: string;
  tiers: TierDraft[];
}

function toDraft(tier: CancellationTierWrite): TierDraft {
  return { minDaysBeforeCheckIn: String(tier.minDaysBeforeCheckIn), refundPercent: String(tier.refundPercent) };
}

/** An empty or unreadable field counts as 0. */
function toNumber(text: string): number {
  const parsed = Number.parseInt(text, 10);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function toWrite(tier: TierDraft): CancellationTierWrite {
  return { minDaysBeforeCheckIn: toNumber(tier.minDaysBeforeCheckIn), refundPercent: toNumber(tier.refundPercent) };
}

/** The longest cancellation terms text the API accepts. */
const TERMS_MAX = 1500;

/**
 * What guests read when no own terms are written. Kept in step with `shared/components/cancellation-policy.tsx` of the
 * guest site, so the owner can see what "empty" means and copy it as a starting point.
 */
const STANDARD_TERMS = [
  'Days are counted before check-in at 00:00, property local time.',
  'If the property has to cancel, you get 100% of what you paid back.',
  'You have no 14-day right of withdrawal because this is a booking for specific dates.',
].join('\n\n');

/** True when the ladder is the one starting row of a new property: a single catch-all, 0 days before check-in, 0% back. */
function isDefaultLadder(tiers: readonly TierDraft[]): boolean {
  const [only] = tiers;
  return tiers.length === 1 && only !== undefined && toNumber(only.minDaysBeforeCheckIn) === 0 && toNumber(only.refundPercent) === 0;
}

function draftFrom(config: PropertyBookingConfig): FormState {
  return {
    rebookable: config.rebookable,
    rebookFeeType: config.rebookFeeType,
    rebookFeeValue: String(config.rebookFeeValue),
    termsText: config.termsText,
    tiers: config.tiers.map(toDraft),
  };
}

/**
 * Per-property refund ladder and rebook flags.
 */
export function PropertyRefundsForm({ propertyId, initial }: PropertyRefundsFormProps): React.JSX.Element {
  const [form, setForm] = useState<FormState>(() => draftFrom(initial));
  // What "Discard changes" goes back to: the last saved rules.
  const [baseline, setBaseline] = useState<FormState>(() => draftFrom(initial));
  const changed = JSON.stringify(form) !== JSON.stringify(baseline);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const onSave = async (): Promise<void> => {
    setPending(true);
    setError(null);
    setWarning(null);
    try {
      const result = await savePropertyBookingConfig(propertyId, {
        rebookable: form.rebookable,
        rebookFeeType: form.rebookFeeType,
        rebookFeeValue: Number.parseFloat(form.rebookFeeValue),
        termsText: form.termsText,
        tiers: form.tiers.map(toWrite),
      });
      const savedDraft = draftFrom(result.config);
      setForm(savedDraft);
      setBaseline(savedDraft);
      if (result.invertedWarning) {
        setWarning('A farther-out tier refunds less than a closer one. Check that is intentional.');
      }
      setSaved(true);
    } catch (err: unknown) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not save refunds');
    } finally {
      setPending(false);
    }
  };

  return (
    <Stack spacing={2} maxWidth={640}>
      <Typography color="text.secondary">
        If a guest cancels, this is how much money they get back. Closer to arrival usually means a smaller
        refund. This only applies to this property.
      </Typography>
      {error !== null ? <Alert severity="error">{error}</Alert> : null}
      {isDefaultLadder(form.tiers) ? (
        <Alert severity="info">
          This property starts with no refund when a guest cancels (0 days before check-in: 0%). Add tiers to give money back to
          guests who cancel earlier, then save.
        </Alert>
      ) : null}
      {warning !== null ? <Alert severity="warning">{warning}</Alert> : null}
      <Alert severity="error">
        Changing dates is not ready yet. Guests have no screen to do it, so keep this off: guests cancel and book again.
      </Alert>
      <FormControlLabel
        control={
          <Switch
            checked={form.rebookable}
            // Off stays off. A property already switched on can still turn it off.
            disabled={!form.rebookable}
            onChange={(event): void => {
              setForm((current): FormState => ({ ...current, rebookable: event.target.checked }));
            }}
          />
        }
        label="Guests can rebook dates on the same stay"
      />
      <FormControl>
        <InputLabel id="rebook-fee">Rebook fee</InputLabel>
        <Select
          disabled={!form.rebookable}
          labelId="rebook-fee"
          label="Rebook fee"
          value={form.rebookFeeType}
          onChange={(event): void => {
            const value = event.target.value;
            if (value !== 'none' && value !== 'fixed' && value !== 'percent') {
              return;
            }
            setForm((current): FormState => ({ ...current, rebookFeeType: value }));
          }}
        >
          <MenuItem value="none">None</MenuItem>
          <MenuItem value="fixed">Fixed (euros)</MenuItem>
          <MenuItem value="percent">Percent of the original booking</MenuItem>
        </Select>
      </FormControl>
      {form.rebookFeeType !== 'none' ? (
        <TextField
          label={form.rebookFeeType === 'fixed' ? 'Fee (euros)' : 'Fee percent'}
          value={form.rebookFeeValue}
          onChange={(event): void => {
            setForm((current): FormState => ({ ...current, rebookFeeValue: event.target.value }));
          }}
        />
      ) : null}
      {form.tiers.map((tier, index): React.JSX.Element => (
        <Stack key={index} direction="row" spacing={2} role="group" aria-label={`Refund tier ${index + 1}`}>
          <TextField
            label="Days before check-in"
            type="number"
            slotProps={{ htmlInput: { min: 0, inputMode: 'numeric' } }}
            value={tier.minDaysBeforeCheckIn}
            onChange={(event): void => {
              const next = event.target.value;
              setForm((current): FormState => ({
                ...current,
                tiers: current.tiers.map((row, rowIndex): TierDraft =>
                  rowIndex === index ? { ...row, minDaysBeforeCheckIn: next } : row,
                ),
              }));
            }}
          />
          <TextField
            label="Refund %"
            type="number"
            slotProps={{ htmlInput: { min: 0, max: 100, inputMode: 'numeric' } }}
            value={tier.refundPercent}
            onChange={(event): void => {
              const next = event.target.value;
              setForm((current): FormState => ({
                ...current,
                tiers: current.tiers.map((row, rowIndex): TierDraft =>
                  rowIndex === index ? { ...row, refundPercent: next } : row,
                ),
              }));
            }}
          />
          <Button
            aria-label={`Remove tier ${index + 1}`}
            onClick={(): void => {
              setForm((current): FormState => ({
                ...current,
                tiers: current.tiers.filter((_, rowIndex): boolean => rowIndex !== index),
              }));
            }}
          >
            Remove
          </Button>
        </Stack>
      ))}
      <Button
        variant="outlined"
        onClick={(): void => {
          setForm((current): FormState => ({
            ...current,
            tiers: [...current.tiers, { minDaysBeforeCheckIn: '0', refundPercent: '0' }],
          }));
        }}
      >
        Add tier
      </Button>
      <Typography variant="h6" component="h3" sx={{ pt: 1 }}>
        Full cancellation terms
      </Typography>
      <Typography color="text.secondary">
        The text guests read under the refund steps. Leave it empty to show the standard wording. Plain text only: a blank line
        starts a new paragraph.
      </Typography>
      <TextField
        label="Your own cancellation terms (optional)"
        multiline
        minRows={5}
        fullWidth
        value={form.termsText}
        onChange={(event): void => {
          setForm((current): FormState => ({ ...current, termsText: event.target.value }));
        }}
        slotProps={{ htmlInput: { maxLength: TERMS_MAX } }}
        helperText={`${String(form.termsText.length)} / ${String(TERMS_MAX)} characters`}
      />
      {form.termsText.trim() !== '' && !/withdraw/i.test(form.termsText) ? (
        <Alert severity="warning">
          Your wording does not mention the 14-day withdrawal right. EU rules require guests to be told before they pay that it
          does not apply to a booking for specific dates. Add that sentence unless you have been advised otherwise.
        </Alert>
      ) : null}
      <Box
        role="group"
        aria-label="The standard wording"
        sx={{ border: 1, borderColor: 'divider', borderRadius: 2, bgcolor: 'background.paper', p: { xs: 2, sm: 2.5 } }}
      >
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={1.5}
          sx={{ alignItems: { sm: 'center' }, justifyContent: 'space-between', mb: 1.5 }}
        >
          <Box>
            <Typography variant="subtitle2" component="h4" sx={{ fontWeight: 700 }}>
              The standard wording
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Guests see this when the box above is empty.
            </Typography>
          </Box>
          <Button
            variant="outlined"
            size="small"
            startIcon={<ContentCopyIcon />}
            sx={{ flexShrink: 0 }}
            onClick={(): void => {
              setForm((current): FormState => ({ ...current, termsText: STANDARD_TERMS }));
            }}
          >
            Copy the standard wording into the box
          </Button>
        </Stack>
        <Stack spacing={1.5} sx={{ borderTop: 1, borderColor: 'divider', pt: 1.5 }}>
          {STANDARD_TERMS.split('\n\n').map((paragraph): React.JSX.Element => (
            <Typography key={paragraph} variant="body2">
              {paragraph}
            </Typography>
          ))}
        </Stack>
      </Box>
      <Stack direction={{ xs: 'column-reverse', sm: 'row' }} spacing={1.5}>
        <Button
          variant="outlined"
          disabled={pending || !changed}
          onClick={(): void => {
            setForm(baseline);
            setError(null);
            setWarning(null);
          }}
        >
          Discard changes
        </Button>
        <Button variant="contained" sx={{ flexGrow: 1 }} disabled={pending} onClick={(): void => void onSave()}>
          {pending ? 'Saving…' : 'Save cancellation rules'}
        </Button>
      </Stack>
      <Snackbar open={saved} autoHideDuration={3000} onClose={(): void => setSaved(false)}>
        <Alert severity="success" onClose={(): void => setSaved(false)}>
          Refunds saved
        </Alert>
      </Snackbar>
    </Stack>
  );
}
