/**
 * Cleanup confirmation modal - shows storage cleanup suggestions to user.
 *
 * Deleting is permanent, so nothing is ticked in advance: the user picks what
 * to delete. The open competition never appears among `candidates`.
 *
 * Competitions spared because they were opened or changed meanwhile are named,
 * but not offered again: against the same old list they would be refused every
 * time. If nothing else is left, the dialog stays open just to say so.
 */

import React, { useEffect, useRef, useState } from 'react';
import { countBucket, track } from '@airq/shared-usage';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  Typography,
  Box,
  List,
  ListItem,
  ListItemText,
  ListItemIcon,
  Checkbox,
  Alert,
  Chip,
  Divider,
  CircularProgress
} from '@mui/material';
import { 
  CleaningServices as CleanIcon,
  Close as CloseIcon,
  Schedule as AgeIcon,
  Storage as ExcessIcon,
  Photo as PhotoIcon,
  Info as InfoIcon
} from '@mui/icons-material';
import type { CleanupCandidate, CleanupOutcome } from '../types/competition';
import { useI18n } from '../contexts/I18nContext';

interface CleanupModalProps {
  open: boolean;
  candidates: CleanupCandidate[];
  /** Deletes the selection; resolves to what it did not delete, and why. */
  onConfirm: (selectedCandidates: CleanupCandidate[]) => Promise<CleanupOutcome>;
  onCancel: () => void;
  loading?: boolean;
}

export const CleanupModal: React.FC<CleanupModalProps> = ({
  open,
  candidates,
  onConfirm,
  onCancel,
  loading: busyElsewhere = false
}) => {
  const { t, locale } = useI18n();
  const [selectedCandidates, setSelectedCandidates] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);
  const [failed, setFailed] = useState<CleanupCandidate[]>([]);
  const [spared, setSpared] = useState<CleanupCandidate[]>([]);
  const loading = busyElsewhere || deleting;
  // Nothing left to pick; the dialog is open only to say what was spared.
  const finished = candidates.length === 0;

  // The list shrinks after a partial delete while the dialog stays open; the
  // offer itself counts once.
  const offerReported = useRef(false);
  useEffect(() => {
    if (!open || candidates.length === 0 || offerReported.current) return;
    offerReported.current = true;
    track('cleanup_offered', { count: countBucket(candidates.length) });
  }, [open, candidates.length]);

  const handleToggleCandidate = (candidateId: string) => {
    const newSelected = new Set(selectedCandidates);
    if (newSelected.has(candidateId)) {
      newSelected.delete(candidateId);
    } else {
      newSelected.add(candidateId);
    }
    setSelectedCandidates(newSelected);
  };

  const handleSelectAll = () => {
    setSelectedCandidates(new Set(candidates.map(c => c.competition.id)));
  };

  const handleSelectNone = () => {
    setSelectedCandidates(new Set());
  };

  /**
   * Run the delete and keep the outcome on screen. On a partial failure the
   * parent leaves the failed candidates listed; they stay ticked, so pressing
   * the button again retries exactly those. Spared ones are only named.
   */
  const handleConfirm = async () => {
    const selected = candidates.filter(c => selectedCandidates.has(c.competition.id));
    setDeleting(true);
    setFailed([]);
    setSpared([]);
    // Reported in `finally`: a rejected delete is an incomplete one, too.
    let complete = false;
    try {
      const outcome = await onConfirm(selected);
      complete = outcome.failed.length + outcome.spared.length === 0;
      setFailed(outcome.failed);
      setSpared(outcome.spared);
      setSelectedCandidates(new Set(outcome.failed.map(c => c.competition.id)));
    } catch (err) {
      console.error('Cleanup failed:', err);
      setFailed(selected);
    } finally {
      track('cleanup_confirmed', { count: countBucket(selected.length), result: complete ? 'ok' : 'partial' });
      setDeleting(false);
    }
  };

  /** Close without deleting; blocked while a delete is still running. */
  const handleClose = () => {
    if (loading) return;
    // Closing after a delete only acknowledges what could not be deleted.
    if (!finished && failed.length === 0) track('cleanup_cancelled', { at: 'dialog' });
    setSelectedCandidates(new Set());
    setFailed([]);
    setSpared([]);
    onCancel();
  };

  const formatReason = (candidate: CleanupCandidate): string => {
    if (candidate.reason === 'age' && candidate.daysOld) {
      return t('cleanup.ageReason', { 
        days: candidate.daysOld, 
        photos: candidate.competition.photoCount 
      });
    }
    return t('cleanup.excessReason', { max: 10 });
  };

  const getReasonIcon = (reason: 'age' | 'excess') => {
    return reason === 'age' ? <AgeIcon color="warning" /> : <ExcessIcon color="info" />;
  };

  const formatDate = (epochMs: number): string => {
    return new Date(epochMs).toLocaleDateString(locale === 'cz' ? 'cs-CZ' : 'en-GB');
  };

  const estimatedFreedSpace = candidates
    .filter(c => selectedCandidates.has(c.competition.id))
    .reduce((total, c) => total + (c.estimatedSizeMB || 0), 0);

  const sparedNotice = spared.length > 0 && (
    <Alert severity="warning" sx={{ mt: finished ? 0 : 2, overflowWrap: 'anywhere' }}>
      {t('cleanup.spared', { names: spared.map(c => c.competition.name).join(', ') })}
    </Alert>
  );

  if (finished) {
    // `open` is false by now, because the parent has nothing left to offer, but
    // what was spared still has to be read.
    return sparedNotice && (
      <Dialog open onClose={handleClose} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <CleanIcon color="primary" />
          {t('cleanup.done')}
        </DialogTitle>
        <DialogContent>{sparedNotice}</DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={handleClose} disabled={loading} color="inherit" startIcon={<CloseIcon />}>
            {t('cleanup.close')}
          </Button>
        </DialogActions>
      </Dialog>
    );
  }

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      maxWidth="md"
      fullWidth
      slotProps={{
        paper: {
          sx: { minHeight: '60vh' }
        }
      }}
    >
      <DialogTitle sx={{ pb: 1 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <CleanIcon color="primary" />
          <Typography variant="h6">
            {t('cleanup.title')}
          </Typography>
        </Box>
      </DialogTitle>

      <DialogContent dividers>
        <Typography variant="body1" sx={{ mb: 2 }}>
          {t('cleanup.subtitle', { count: candidates.length })}
        </Typography>

        {/* Selection controls */}
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mb: 2 }}>
          <Button size="small" onClick={handleSelectAll} variant="outlined">
            {t('common.selectAll')}
          </Button>
          <Button size="small" onClick={handleSelectNone} variant="outlined">
            {t('common.selectNone')}
          </Button>
          <Box sx={{ flexGrow: 1 }} />
          <Chip 
            size="small" 
            label={`${t('common.selected')}: ${selectedCandidates.size}/${candidates.length}`}
            color={selectedCandidates.size > 0 ? 'primary' : 'default'}
          />
        </Box>

        {/* Candidates list */}
        <List dense>
          {candidates.map((candidate, index) => {
            const isSelected = selectedCandidates.has(candidate.competition.id);
            
            return (
              <React.Fragment key={candidate.competition.id}>
                <ListItem
                  // MUI v7's `ListItem` has no `disabled` prop (it lives on
                  // `ListItemButton` now), so the old `disabled={loading}` was
                  // forwarded to the underlying <li> and did nothing. Express
                  // the same intent explicitly: while a cleanup is running the
                  // row ignores clicks and stops looking interactive. The inner
                  // Checkbox keeps its own `disabled={loading}`.
                  onClick={() => { if (!loading) handleToggleCandidate(candidate.competition.id); }}
                  sx={{
                    cursor: loading ? 'default' : 'pointer',
                    opacity: loading ? 0.5 : 1,
                    '&:hover': { backgroundColor: loading ? 'transparent' : 'action.hover' },
                    borderRadius: 1,
                    mb: 1
                  }}
                >
                  <ListItemIcon>
                    <Checkbox
                      checked={isSelected}
                      onClick={(e) => { e.stopPropagation(); }}
                      onChange={(e) => { e.stopPropagation(); handleToggleCandidate(candidate.competition.id); }}
                      disabled={loading}
                    />
                  </ListItemIcon>
                  
                  <ListItemIcon>
                    {getReasonIcon(candidate.reason)}
                  </ListItemIcon>
                  
                  <ListItemText
                    primary={
                      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
                        <Typography variant="subtitle2" sx={{ fontWeight: 600, overflowWrap: 'anywhere', minWidth: 0 }}>
                          {candidate.competition.name}
                        </Typography>
                        <Chip 
                          size="small" 
                          icon={<PhotoIcon />}
                          label={t('competition.photos', { count: candidate.competition.photoCount })}
                          variant="outlined"
                          sx={{ fontSize: '0.75rem' }}
                        />
                      </Box>
                    }
                    secondary={
                      <Box>
                        <Typography variant="body2" sx={{
                          color: "text.secondary"
                        }}>
                          {formatReason(candidate)}
                        </Typography>
                        <Typography variant="caption" sx={{
                          color: "text.secondary"
                        }}>
                          {t('cleanup.lastChange', { date: formatDate(candidate.changedAt) })}
                        </Typography>
                      </Box>
                    }
                  />
                </ListItem>

                {index < candidates.length - 1 && <Divider variant="inset" />}
              </React.Fragment>
            );
          })}
        </List>

        {/* Summary information */}
        <Box sx={{ mt: 3 }}>
          <Alert severity="info" icon={<InfoIcon />}>
            <Typography variant="body2">
              {t('cleanup.autoCleanupInfo')}
            </Typography>
            
            {selectedCandidates.size > 0 && (
              <Box sx={{ mt: 1 }}>
                <Typography variant="body2">
                  {t('cleanup.willFree', { size: `~${estimatedFreedSpace.toFixed(1)}MB` })}
                </Typography>
              </Box>
            )}
          </Alert>
          {failed.length > 0 && (
            <Alert severity="error" sx={{ mt: 2, overflowWrap: 'anywhere' }}>
              {t('cleanup.failed', { names: failed.map(c => c.competition.name).join(', ') })}
            </Alert>
          )}
          {sparedNotice}
        </Box>
      </DialogContent>

      <DialogActions sx={{ px: 3, py: 2 }}>
        <Button 
          onClick={handleClose}
          disabled={loading}
          color="inherit"
        >
          {t('cleanup.keepAll')}
        </Button>
        
        <Button 
          onClick={handleConfirm}
          variant="contained"
          disabled={selectedCandidates.size === 0 || loading}
          startIcon={loading ? <CircularProgress size={16} color="inherit" /> : <CleanIcon />}
          color="warning"
        >
          {loading 
            ? t(deleting ? 'cleanup.deleting' : 'common.loading')
            : t('cleanup.deleteSelected')
          }
        </Button>
      </DialogActions>
    </Dialog>
  );
};
