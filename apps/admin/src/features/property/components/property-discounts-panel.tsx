/**
 * @file apps/admin/src/features/property/components/property-discounts-panel.tsx
 * @feature property
 * @dependencies use-property-discounts, discount-dialog
 */

'use client';

import type { Discount, HouseSummary } from '@resort-booking/shared-types';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  MenuItem,
  Skeleton,
  Snackbar,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import FilterAltOffOutlinedIcon from '@mui/icons-material/FilterAltOffOutlined';
import EventBusyOutlinedIcon from '@mui/icons-material/EventBusyOutlined';
import PowerSettingsNewIcon from '@mui/icons-material/PowerSettingsNew';
import ScheduleOutlinedIcon from '@mui/icons-material/ScheduleOutlined';
import { useState } from 'react';
import { ConfirmDialog } from '@/shared/components/confirm-dialog';
import { HelpTip } from '@/shared/components/help-tip';
import { RowOpenButton } from '@/shared/components/row-open-button';
import { SearchField } from '@/shared/components/search-field';
import { useCompactLayout } from '@/shared/hooks/use-compact-layout';
import { localTodayIso } from '@/shared/utils/month-bounds';
import { usePropertyDiscounts, type DiscountSwitchPatch } from '../hooks/use-property-discounts';
import {
  discountStatus,
  summarizeConditions,   summarizeEffect,
  summarizeScope,
  summarizeStacking,
  summarizeUses,
  type DiscountStatusKind,
} from '../utils/discount-draft';
import {
  DEFAULT_DISCOUNT_FILTERS,
  DISCOUNT_PAGE_SIZE,
  filterDiscounts,
  guestLimitLabel,
  hasActiveFilters,
  couponCodeOf,
  NO_DISCOUNT_FILTERS,
  PROMOTED_FILTER_OPTIONS,
  STATUS_FILTER_OPTIONS,
  TYPE_FILTER_OPTIONS,
  type DiscountFilters,
  type DiscountPromotedFilter,
  type DiscountStatusFilter,
  type DiscountTypeFilter,
} from '../utils/discount-filter';
import { AllHousesDiscountWarningDialog } from './all-houses-discount-warning-dialog';
import { DiscountDialog } from './discount-dialog';

interface PropertyDiscountsPanelProps {
  propertyId: string;
  houses: readonly HouseSummary[];
  /** Today's local date (YYYY-MM-DD). Defaults to the browser's today; tests pass a fixed day. */
  today?: string;
  /** The filters the list opens with. Defaults to Live only; tests pass everything. */
  initialFilters?: DiscountFilters;
}

const STATUS_ICON: Record<DiscountStatusKind, React.ReactElement> = {
  off: <PowerSettingsNewIcon />,
  used_up: <BlockOutlinedIcon />,
  ended: <EventBusyOutlinedIcon />,
  starts: <ScheduleOutlinedIcon />,
  live: <CheckCircleOutlineIcon />,
};

const STATUS_COLOR: Record<DiscountStatusKind, 'default' | 'success' | 'warning' | 'info'> = {
  off: 'default',
  used_up: 'warning',
  ended: 'default',
  starts: 'info',
  live: 'success',
};

/**
 * Discounts for one property: long stay, early bird, promo codes and so on. Automatic discounts never stack
 * (the guest gets the best one); a promo code stacks after it.
 */
export function PropertyDiscountsPanel({ propertyId, houses, today, initialFilters = DEFAULT_DISCOUNT_FILTERS }: PropertyDiscountsPanelProps): React.JSX.Element {
  const [clockToday] = useState<string>(() => localTodayIso());
  const todayIso = today ?? clockToday;
  const state = usePropertyDiscounts(propertyId);
  const compact = useCompactLayout();
  const [deleteId, setDeleteId] = useState<string | null>(null);
  // A promo-code discount asks before it goes on the website: that makes the code itself public.
  const [promoteCode, setPromoteCode] = useState<Discount | null>(null);
  const switchProps = (discount: Discount): SwitchControlsProps => ({
    discount,
    disabled: state.togglingId === discount.id,
    onToggle: (patch: DiscountSwitchPatch): void => {
      if (patch.promoted === true && couponCodeOf(discount) !== null) {
        setPromoteCode(discount);
        return;
      }
      void state.toggle(discount, patch);
    },
  });
  // The filters are local to this screen (like the audit log): nothing is saved or put in the address.
  const [filters, setFilters] = useState<DiscountFilters>(initialFilters);
  const [shown, setShown] = useState(DISCOUNT_PAGE_SIZE);
  const currencyCode = houses[0]?.currencyCode ?? 'EUR';
  const matching = filterDiscounts(state.discounts, filters, todayIso);
  const visible = matching.slice(0, shown);
  const filtered = hasActiveFilters(filters);
  const changeFilters = (patch: Partial<DiscountFilters>): void => {
    setFilters((current): DiscountFilters => ({ ...current, ...patch }));
    setShown(DISCOUNT_PAGE_SIZE);
  };
  const clearFilters = (): void => {
    setFilters(NO_DISCOUNT_FILTERS);
    setShown(DISCOUNT_PAGE_SIZE);
  };

  return (
    <Stack spacing={2}>
      <Typography color="text.secondary">
        Discounts come off the price of the nights. Automatic discounts do not stack: the guest gets the best one that fits.
        A promo code is a coupon and stacks after it. Set a limit and a discount stops being offered once it is used up.
        Bookings already made keep the price the guest was quoted.
      </Typography>
      {state.error !== null && !state.formOpen ? (
        <Alert severity="error" onClose={state.clearError}>
          {state.error}
        </Alert>
      ) : null}
      {state.loading ? <Skeleton variant="rounded" height={96} role="status" aria-label="Loading discounts" /> : null}
      {!state.loading && state.discounts.length === 0 ? (
        <>
          <Typography>No discounts yet. Add one, for example 10% off bookings of 7 nights or more.</Typography>
          <Button variant="contained" onClick={state.openCreate} sx={{ alignSelf: 'flex-start' }}>
            Add a discount
          </Button>
        </>
      ) : null}
      {state.discounts.length > 0 ? (
        <Stack spacing={1} component="section" aria-label="Filter discounts">
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
            <SearchField
              fullWidth
              label="Search by name or code"
              value={filters.search}
              onChange={(search): void => changeFilters({ search })}
            />
            <TextField
              select
              size="small"
              label="Type"
              value={filters.type}
              onChange={(event): void => changeFilters({ type: event.target.value as DiscountTypeFilter })}
              sx={{ minWidth: { sm: 210 } }}
            >
              {TYPE_FILTER_OPTIONS.map((option): React.JSX.Element => (
                <MenuItem key={option.value} value={option.value}>
                  {option.label}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              size="small"
              label="Status"
              value={filters.status}
              onChange={(event): void => changeFilters({ status: event.target.value as DiscountStatusFilter })}
              sx={{ minWidth: { sm: 170 } }}
            >
              {STATUS_FILTER_OPTIONS.map((option): React.JSX.Element => (
                <MenuItem key={option.value} value={option.value}>
                  {option.label}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              size="small"
              label="Promoted"
              value={filters.promoted}
              onChange={(event): void => changeFilters({ promoted: event.target.value as DiscountPromotedFilter })}
              sx={{ minWidth: { sm: 210 } }}
            >
              {PROMOTED_FILTER_OPTIONS.map((option): React.JSX.Element => (
                <MenuItem key={option.value} value={option.value}>
                  {option.label}
                </MenuItem>
              ))}
            </TextField>
            <Button variant="contained" onClick={state.openCreate} sx={{ flexShrink: 0, whiteSpace: 'nowrap', minHeight: 40 }}>
              Add a discount
            </Button>
          </Stack>
          <Stack direction="row" spacing={1} alignItems="center">
            <Typography variant="body2" color="text.secondary" role="status">
              Showing {String(visible.length)} of {String(matching.length)}
              {filtered ? ` matching, ${String(state.discounts.length)} in all` : ''}
            </Typography>
            {filtered ? (
              <Button size="small" startIcon={<FilterAltOffOutlinedIcon fontSize="small" />} onClick={clearFilters}>
                Clear filters
              </Button>
            ) : null}
          </Stack>
        </Stack>
      ) : null}
      {state.discounts.length > 0 && matching.length === 0 ? (
        <Typography>{filters.status === 'live' ? 'No discounts match these filters (only live ones are shown). Clear the filters to see them all.' : 'No discounts match these filters'}</Typography>
      ) : null}
      {matching.length > 0 && compact ? (
        <Box component="ul" aria-label="Discounts" sx={{ listStyle: 'none', m: 0, p: 0, display: 'grid', gap: 1.5 }}>
          {visible.map((discount): React.JSX.Element => (
            <Box
              component="li"
              key={discount.id}
              onClick={(): void => state.openEdit(discount)}
              sx={{ p: 1.5, border: 1, borderColor: 'divider', borderRadius: 2, bgcolor: 'background.paper', cursor: 'pointer' }}
            >
              <Typography sx={{ fontWeight: 600 }}>
                <RowOpenButton label={discount.label} onOpen={(): void => state.openEdit(discount)}>
                  {discount.label}
                </RowOpenButton>
              </Typography>
              <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" alignItems="center" sx={{ mt: 0.75 }}>
                <StatusChip discount={discount} today={todayIso} />
                {guestLimitLabel(discount) === null ? null : <Chip size="small" variant="outlined" label={guestLimitLabel(discount)} />}
              </Stack>
              <Typography sx={{ mt: 1, fontWeight: 600 }}>{summarizeEffect(discount.effect, currencyCode)}</Typography>
              <Typography variant="body2" color="text.secondary">
                {summarizeConditions(discount)}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Applies to: {summarizeScope(discount.houseIds, houses)}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {summarizeStacking(discount)} · Uses: {summarizeUses(discount.redemptions, discount.maxRedemptions)}
              </Typography>
              <Stack direction="row" spacing={2} useFlexGap flexWrap="wrap" sx={{ mt: 1 }} onClick={(event): void => event.stopPropagation()}>
                <DiscountSwitch kind="active" {...switchProps(discount)} />
                <DiscountSwitch kind="promoted" {...switchProps(discount)} />
              </Stack>
              <Stack direction="row" spacing={1} sx={{ mt: 1.5 }}>
                <Button
                  variant="outlined"
                  size="small"
                  color="error"
                  aria-label={`Delete, ${discount.label}`}
                  onClick={(event): void => {
                    event.stopPropagation();
                    setDeleteId(discount.id);
                  }}
                >
                  Delete
                </Button>
              </Stack>
            </Box>
          ))}
        </Box>
      ) : null}
      {matching.length > 0 && !compact ? (
        <TableContainer sx={{ overflowX: 'auto' }}>
        <Table aria-label="Discounts" sx={{ minWidth: 1120, '& td, & th': { py: 1.5 }, '& th': { whiteSpace: 'nowrap' } }}>
          <TableHead>
            <TableRow>
              <TableCell sx={{ minWidth: 200 }}>Discount</TableCell>
              <TableCell>Off</TableCell>
              <TableCell>When</TableCell>
              <TableCell>Applies to</TableCell>
              <TableCell>Stacking</TableCell>
              <TableCell>Uses</TableCell>
              <TableCell>
                Active
                <HelpTip label="What does Active mean?">
                  Switched on, guests can get this discount. Switched off, it is paused and nobody gets it. Dates and use limits still apply: a discount that is on only runs inside its dates, and until it is used up.
                </HelpTip>
              </TableCell>
              <TableCell align="center">
                Promoted
                <HelpTip label="What does Promoted mean?">
                  Shows this offer on the website before guests pick their dates. For a promo code, it also makes the code public.
                </HelpTip>
              </TableCell>
              <TableCell>
                <Box component="span" sx={{ position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}>
                  Actions
                </Box>
              </TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {visible.map((discount): React.JSX.Element => (
              <TableRow
                key={discount.id}
                hover
                sx={{ cursor: 'pointer' }}
                onClick={(): void => state.openEdit(discount)}
              >
                <TableCell>
                  <RowOpenButton label={discount.label} onOpen={(): void => state.openEdit(discount)}>
                    {discount.label}
                  </RowOpenButton>
                  {guestLimitLabel(discount) === null ? null : (
                    <>
                      {' '}
                      <Chip size="small" variant="outlined" label={guestLimitLabel(discount)} />
                    </>
                  )}
                </TableCell>
                <TableCell>{summarizeEffect(discount.effect, currencyCode)}</TableCell>
                <TableCell sx={{ whiteSpace: 'nowrap' }}>{summarizeConditions(discount)}</TableCell>
                <TableCell>{summarizeScope(discount.houseIds, houses)}</TableCell>
                <TableCell sx={{ minWidth: 240 }}>
                  {summarizeStacking(discount)}
                </TableCell>
                <TableCell sx={{ whiteSpace: 'nowrap' }}>
                  {summarizeUses(discount.redemptions, discount.maxRedemptions)}
                </TableCell>
                <TableCell onClick={(event): void => event.stopPropagation()} sx={{ whiteSpace: 'nowrap' }}>
                  <Stack direction="row" alignItems="center" spacing={0.5}>
                    <DiscountSwitch kind="active" {...switchProps(discount)} compact />
                    <StatusText discount={discount} today={todayIso} />
                  </Stack>
                </TableCell>
                <TableCell align="center" onClick={(event): void => event.stopPropagation()}>
                  <DiscountSwitch kind="promoted" {...switchProps(discount)} compact />
                </TableCell>
                <TableCell align="right" sx={{ whiteSpace: 'nowrap' }} onClick={(event): void => event.stopPropagation()}>
                  <Button
                    size="small"
                    color="error"
                    aria-label={`Delete, ${discount.label}`}
                    onClick={(event): void => {
                      event.stopPropagation();
                      setDeleteId(discount.id);
                    }}
                  >
                    Delete
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        </TableContainer>
      ) : null}
      {matching.length > shown ? (
        <Button variant="outlined" onClick={(): void => setShown((count): number => count + DISCOUNT_PAGE_SIZE)}>
          Show {String(Math.min(DISCOUNT_PAGE_SIZE, matching.length - shown))} more
        </Button>
      ) : null}
      <DiscountDialog
        open={state.formOpen}
        editing={state.editingId !== null}
        draft={state.draft}
        houses={houses}
        currencyCode={currencyCode}
        today={todayIso}
        error={state.error}
        saving={state.saving}
        onChange={state.updateDraft}
        onSave={(): void => void state.save()}
        onClose={state.closeForm}
      />
      {state.allHousesWarning ? (
        <AllHousesDiscountWarningDialog
          label={state.draft.label.trim()}
          effectText={
            state.draft.effectKind === 'percent' ? `${state.draft.value.trim()}%` : `${state.draft.value.trim()} ${currencyCode}`
          }
          pending={state.saving}
          onCancel={state.cancelAllHouses}
          onConfirm={(): void => void state.confirmAllHouses()}
        />
      ) : null}
      <ConfirmDialog
        open={promoteCode !== null}
        title="Show this code on the website?"
        confirmLabel="Show on the website"
        pending={state.togglingId !== null}
        onClose={(): void => setPromoteCode(null)}
        onConfirm={(): void => {
          const discount = promoteCode;
          setPromoteCode(null);
          if (discount !== null) {
            void state.toggle(discount, { promoted: true });
          }
        }}
      >
        Promoting a promo-code discount makes the code itself public: guests will see{' '}
        <strong>{promoteCode === null ? '' : couponCodeOf(promoteCode)}</strong> on the website before they pick dates.
      </ConfirmDialog>
      <Dialog open={deleteId !== null} onClose={(): void => setDeleteId(null)} aria-labelledby="delete-discount-title">
        <DialogTitle id="delete-discount-title">Remove this discount?</DialogTitle>
        <DialogContent>
          <Typography>
            Guests will stop getting it right away. Bookings already made keep the price the guest was quoted. To pause it
            instead, edit it and switch it off.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button autoFocus onClick={(): void => setDeleteId(null)}>
            Keep it
          </Button>
          <Button
            color="error"
            variant="contained"
            onClick={(): void => {
              const id = deleteId;
              setDeleteId(null);
              if (id !== null) {
                void state.remove(id);
              }
            }}
          >
            Remove
          </Button>
        </DialogActions>
      </Dialog>
      <Snackbar open={state.notice !== null} autoHideDuration={4000} onClose={state.clearNotice} message={state.notice ?? ''} />
    </Stack>
  );
}

interface StatusChipProps {
  discount: Parameters<typeof discountStatus>[0];
  today: string;
}

/**
 * One status per discount: Live, Starts 1 Dec, Ended, Used up or Off. An icon and the word say it, not colour alone.
 */
function StatusChip({ discount, today }: StatusChipProps): React.JSX.Element {
  const status = discountStatus(discount, today);
  return (
    <Chip size="small" icon={STATUS_ICON[status.kind]} color={STATUS_COLOR[status.kind]} label={status.label} data-status={status.kind} />
  );
}

const STATUS_TEXT_COLOR: Record<DiscountStatusKind, string> = {
  off: 'text.secondary',
  used_up: 'warning.dark',
  ended: 'text.secondary',
  starts: 'info.dark',
  live: 'success.dark',
};

/**
 * Beside the Active switch, only when the discount is switched on but not running today, and why: Starts 1 Dec, Ended
 * or Used up. A running discount is the green switch and a switched-off one is the grey switch, so neither needs a word.
 * An icon and the word say it, not colour alone.
 */
function StatusText({ discount, today }: StatusChipProps): React.JSX.Element | null {
  const status = discountStatus(discount, today);
  if (status.kind === 'live' || status.kind === 'off') {
    return null;
  }
  return (
    <Box
      component="span"
      data-status={status.kind}
      sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, color: STATUS_TEXT_COLOR[status.kind], fontWeight: 600, '& svg': { fontSize: 18 } }}
    >
      {STATUS_ICON[status.kind]}
      <Typography component="span" variant="body2" sx={{ fontWeight: 'inherit', color: 'inherit' }}>
        {status.label}
      </Typography>
    </Box>
  );
}

interface SwitchControlsProps {
  discount: Discount;
  disabled: boolean;
  onToggle: (patch: DiscountSwitchPatch) => void;
}

interface DiscountSwitchProps extends SwitchControlsProps {
  kind: 'active' | 'promoted';
  /** In the table the column header already names the switch, so only the screen reader label stays. */
  compact?: boolean;
}

/**
 * One on/off switch for a discount, saved the moment it is pressed. The label names the discount so a screen reader
 * hears which row it belongs to.
 */
function DiscountSwitch({ kind, discount, disabled, onToggle, compact = false }: DiscountSwitchProps): React.JSX.Element {
  const checked = kind === 'active' ? discount.active : discount.promoted;
  const name = kind === 'active' ? 'Active' : 'Promoted';
  const control = (
    <Switch
      size="small"
      color={kind === 'active' ? 'success' : 'primary'}
      checked={checked}
      disabled={disabled}
      onChange={(event): void => onToggle(kind === 'active' ? { active: event.target.checked } : { promoted: event.target.checked })}
      slotProps={{ input: { 'aria-label': `${name}: ${discount.label}` } }}
    />
  );
  return compact ? control : <FormControlLabel control={control} label={name} />;
}
