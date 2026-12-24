/**
 * @file apps/admin/src/features/property/components/house-calendar-sync-dialog.tsx
 * @feature property
 * @dependencies use-calendar-sync, calendar-sync-labels, ConfirmDialog
 */

'use client';

import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import PauseCircleOutlineIcon from '@mui/icons-material/PauseCircleOutline';
import PlayArrowOutlinedIcon from '@mui/icons-material/PlayArrowOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import SyncOutlinedIcon from '@mui/icons-material/SyncOutlined';
import type { CalendarImportSource, HouseSummary, StayCalendarLink } from '@resort-booking/shared-types';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Skeleton,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useState } from 'react';
import { ConfirmDialog } from '@/shared/components/confirm-dialog';
import { useCompactLayout } from '@/shared/hooks/use-compact-layout';
import { useIsAdmin } from '@/shared/hooks/use-staff-role';
import { useCalendarSync } from '../hooks/use-calendar-sync';
import { clashText, IMPORT_SOURCE_OPTIONS, linkSummary } from '../utils/calendar-sync-labels';

interface HouseCalendarSyncDialogProps {
  open: boolean;
  house: HouseSummary | null;
  onClose: () => void;
}

const STATUS_CHIP = {
  ok: { label: 'Working', color: 'success' },
  problem: { label: 'Problem', color: 'error' },
  never: { label: 'Not read yet', color: 'default' },
  paused: { label: 'Paused', color: 'warning' },
} as const;

/**
 * Calendar sync for one stay: read the busy nights of Airbnb and other sites so nobody books them twice, and give the
 * other sites a private address to read our own bookings. Admins change it; employees only look. The addresses of the
 * other sites are kept secret: only the site and the last characters are shown.
 */
export function HouseCalendarSyncDialog({ open, house, onClose }: HouseCalendarSyncDialogProps): React.JSX.Element {
  const state = useCalendarSync(house?.id ?? null, open);
  const isAdmin = useIsAdmin();
  const compact = useCompactLayout();
  const [removing, setRemoving] = useState<StayCalendarLink | null>(null);
  const [pausing, setPausing] = useState<StayCalendarLink | null>(null);
  const [renewing, setRenewing] = useState(false);
  const [copied, setCopied] = useState<'ok' | 'failed' | null>(null);
  const feed = state.sync?.exportFeed ?? null;
  const feedText = feed === null ? '' : (feed.url ?? feed.path);
  const adding = state.working === 'add';
  const canAdd = state.draft.label.trim() !== '' && state.draft.url.trim().length >= 12 && state.working === null;

  const copy = (): void => {
    void navigator.clipboard
      .writeText(feedText)
      .then((): void => setCopied('ok'))
      .catch((): void => setCopied('failed'));
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="md" fullScreen={compact} aria-labelledby="calendar-sync-title">
      <DialogTitle id="calendar-sync-title">Calendar sync{house === null ? '' : `: ${house.name}`}</DialogTitle>
      <DialogContent>
        <Stack spacing={3} sx={{ pt: 0.5 }}>
          {!isAdmin ? <Alert severity="info">You can see how the sync is doing. Only an admin can change it.</Alert> : null}
          {state.loadError !== null ? (
            <Alert severity="error" action={<Button color="inherit" size="small" onClick={state.reload}>Try again</Button>}>
              {state.loadError}
            </Alert>
          ) : null}
          {state.actionError !== null ? <Alert severity="error">{state.actionError}</Alert> : null}
          {state.notice !== null ? (
            <Alert severity="success" onClose={state.clearNotice}>
              {state.notice}
            </Alert>
          ) : null}

          <Box component="section" aria-labelledby="calendar-in-title">
            <Typography id="calendar-in-title" variant="h6" component="h3">
              Get bookings from other sites
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
              Paste the calendar link from Airbnb, Booking.com or another site. The nights they show as busy are blocked here, so nobody can book them twice. The
              calendar is read about every 15 minutes. A booking made here is never removed because of it.
            </Typography>
            <Box component="ul" aria-label="What to know about the other sites" sx={{ m: 0, mb: 1.5, pl: 2.5, color: 'text.secondary', typography: 'body2' }}>
              <li>Airbnb reads our link about every 3 hours. In Airbnb you can press “Refresh Calendar” on the connected calendar to speed it up.</li>
              <li>Nights Airbnb blocks for minimum stay, preparation time or advance notice also block this calendar.</li>
              <li>Booking.com does not offer calendar links for every property: if you cannot find the option there, it is not available for that property.</li>
            </Box>
            {state.sync === null && state.loading ? (
              <Skeleton variant="rounded" height={86} role="status" aria-label="Loading calendar links" />
            ) : state.sync !== null && state.sync.links.length === 0 ? (
              <Typography color="text.secondary" sx={{ mb: 1 }}>
                No links yet.
              </Typography>
            ) : (
              <Stack component="ul" spacing={1.5} sx={{ listStyle: 'none', m: 0, p: 0, mb: 2 }} aria-label="Calendar links">
                {(state.sync?.links ?? []).map((link): React.JSX.Element => {
                  const chip = STATUS_CHIP[link.status];
                  const busy = state.working === link.id;
                  return (
                    <Box component="li" key={link.id} sx={{ p: 1.5, border: 1, borderColor: link.status === 'problem' ? 'error.main' : 'divider', borderRadius: 2 }}>
                      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                        <Typography sx={{ fontWeight: 600 }}>{link.label}</Typography>
                        <Chip size="small" variant="outlined" label={IMPORT_SOURCE_OPTIONS.find((option) => option.value === link.source)?.label ?? link.source} />
                        <Chip size="small" color={chip.color} label={chip.label} />
                      </Stack>
                      <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
                        {link.maskedUrl}
                      </Typography>
                      <Typography variant="body2">{linkSummary(link)}</Typography>
                      {link.status === 'problem' && link.lastError !== null ? (
                        <Alert severity="error" sx={{ mt: 1 }}>
                          {link.lastError}
                        </Alert>
                      ) : null}
                      {link.status === 'ok' && link.clashes.length > 0 ? (
                        <Alert severity="warning" sx={{ mt: 1 }}>
                          {link.label} shows these nights as busy, but a booking made here already holds them. The booking here is kept: check both and cancel one.{' '}
                          {link.clashes.map(clashText).join(' · ')}
                        </Alert>
                      ) : null}
                      {isAdmin ? (
                        <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
                          {link.enabled ? (
                            <Button size="small" startIcon={busy ? <CircularProgress size={14} /> : <SyncOutlinedIcon fontSize="small" />} disabled={state.working !== null} aria-label={`Check now, ${link.label}`} onClick={(): void => void state.check(link.id)}>
                              Check now
                            </Button>
                          ) : (
                            <Button size="small" startIcon={busy ? <CircularProgress size={14} /> : <PlayArrowOutlinedIcon fontSize="small" />} disabled={state.working !== null} aria-label={`Resume, ${link.label}`} onClick={(): void => void state.resume(link.id)}>
                              Resume
                            </Button>
                          )}
                          {link.enabled ? (
                            <Button size="small" startIcon={<PauseCircleOutlineIcon fontSize="small" />} disabled={state.working !== null} aria-label={`Pause, ${link.label}`} onClick={(): void => setPausing(link)}>
                              Pause
                            </Button>
                          ) : null}
                          <Button size="small" color="error" disabled={state.working !== null} aria-label={`Remove, ${link.label}`} onClick={(): void => setRemoving(link)}>
                            Remove
                          </Button>
                        </Stack>
                      ) : null}
                    </Box>
                  );
                })}
              </Stack>
            )}

            {isAdmin ? (
              <Stack component="form" spacing={1.5} onSubmit={(event): void => { event.preventDefault(); if (canAdd) { void state.add(); } }} aria-label="Add a calendar link">
                <Typography variant="subtitle2" component="h4">
                  Add a link
                </Typography>
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
                  <TextField
                    select
                    size="small"
                    label="Site"
                    value={state.draft.source}
                    onChange={(event): void => state.setDraft({ source: event.target.value as CalendarImportSource })}
                    sx={{ minWidth: { sm: 190 } }}
                  >
                    {IMPORT_SOURCE_OPTIONS.map((option): React.JSX.Element => (
                      <MenuItem key={option.value} value={option.value}>
                        {option.label}
                      </MenuItem>
                    ))}
                  </TextField>
                  <TextField size="small" label="Name" value={state.draft.label} onChange={(event): void => state.setDraft({ label: event.target.value })} slotProps={{ htmlInput: { maxLength: 60 } }} fullWidth />
                </Stack>
                <TextField
                  size="small"
                  label="Calendar link"
                  value={state.draft.url}
                  onChange={(event): void => state.setDraft({ url: event.target.value })}
                  helperText="The full address, starting with https://. Look for “Export calendar” or “iCal link” in the calendar settings of the other site. It is kept secret and never shown again."
                  slotProps={{ htmlInput: { maxLength: 2000, autoComplete: 'off', spellCheck: false } }}
                  fullWidth
                />
                <Box>
                  <Button type="submit" variant="contained" disabled={!canAdd} startIcon={adding ? <CircularProgress size={16} color="inherit" /> : undefined}>
                    {adding ? 'Checking the link…' : 'Add and check'}
                  </Button>
                </Box>
              </Stack>
            ) : null}
          </Box>

          {isAdmin ? (
            <Box component="section" aria-labelledby="calendar-out-title">
              <Typography id="calendar-out-title" variant="h6" component="h3">
                Send our bookings to other sites
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
                Give this private link to Airbnb, Booking.com or another site (in the place where you add another calendar). They block the nights taken here. It shows only
                which nights are taken: never names or prices. Nights that came from one site are not passed on to another site. Other sites may take several hours to read it.
              </Typography>
              {feed === null ? (
                state.loading ? <Skeleton variant="rounded" height={40} role="status" aria-label="Loading our calendar link" /> : null
              ) : (
                <Stack spacing={1}>
                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                    <TextField size="small" label="Our calendar link" value={feedText} fullWidth slotProps={{ htmlInput: { readOnly: true, 'aria-label': 'Our calendar link' } }} />
                    <Button variant="outlined" startIcon={<ContentCopyOutlinedIcon fontSize="small" />} onClick={copy} sx={{ flexShrink: 0 }}>
                      {copied === 'ok' ? 'Copied' : 'Copy'}
                    </Button>
                    <Box role="status" sx={{ position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}>
                      {copied === 'ok' ? 'Link copied' : ''}
                    </Box>
                  </Stack>
                  {feed.url === null ? (
                    <Alert severity="info">
                      This is only the end of the address. Put the public address of the API in front of it (ask whoever runs this system to set API_PUBLIC_URL, then reload).
                    </Alert>
                  ) : null}
                  {copied === 'failed' ? <Alert severity="warning">Copying did not work. Select the link and copy it yourself.</Alert> : null}
                  <Box>
                    <Button size="small" startIcon={state.working === 'renew' ? <CircularProgress size={14} /> : <RefreshOutlinedIcon fontSize="small" />} disabled={state.working !== null} onClick={(): void => setRenewing(true)}>
                      Make a new link
                    </Button>
                  </Box>
                </Stack>
              )}
            </Box>
          ) : null}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>

      <ConfirmDialog
        open={removing !== null}
        title={`Remove the ${removing?.label ?? ''} link?`}
        confirmLabel="Remove link"
        destructive
        pending={state.working !== null}
        onClose={(): void => setRemoving(null)}
        onConfirm={(): void => {
          const target = removing;
          setRemoving(null);
          if (target !== null) {
            void state.remove(target.id);
          }
        }}
      >
        The nights this link blocked are free again straight away, so guests can book them. Bookings made here are not touched. You can add the link again later.
      </ConfirmDialog>
      <ConfirmDialog
        open={pausing !== null}
        title={`Pause the ${pausing?.label ?? ''} link?`}
        confirmLabel="Pause link"
        destructive
        pending={state.working !== null}
        onClose={(): void => setPausing(null)}
        onConfirm={(): void => {
          const target = pausing;
          setPausing(null);
          if (target !== null) {
            void state.pause(target.id);
          }
        }}
      >
        The nights this link blocks are free again straight away, so guests can book them here. A booking made on the other site in the meantime could then clash
        with one made here. Resume reads the calendar again at once. The link itself is kept.
      </ConfirmDialog>
      <ConfirmDialog
        open={renewing}
        title="Make a new link for our calendar?"
        confirmLabel="Make a new link"
        destructive
        pending={state.working !== null}
        onClose={(): void => setRenewing(false)}
        onConfirm={(): void => {
          setRenewing(false);
          setCopied(null);
          void state.renew();
        }}
      >
        The old link stops working at once. Paste the new link into every site that reads it, or they will keep showing old nights.
      </ConfirmDialog>
    </Dialog>
  );
}
