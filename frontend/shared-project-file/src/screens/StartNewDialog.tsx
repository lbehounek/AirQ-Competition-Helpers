import { useState } from 'react';
import type { SafeReadStorage } from '@airq/shared-storage';
import type { ShellLocale } from '@airq/shared-shell/texts';
import { Button } from '@mui/material';
import ArchiveOutlined from '@mui/icons-material/ArchiveOutlined';
import ArrowForward from '@mui/icons-material/ArrowForward';
import { CancelButton, focusInPlace, Frame, Line } from './Frame';
import { SaveProjectDialog } from './SaveProjectDialog';
import { projectTexts } from './texts';

export interface StartNewDialogProps {
  locale: ShellLocale;
  storage: SafeReadStorage;
  /** The competition open until now. */
  competition: { id: string; name: string };
  /** Go on to the new competition, with or without the file. */
  onContinue: () => void;
  onClose: () => void;
}

/**
 * Before a new competition is started on the web: offers to keep the current one in a
 * file (decision of the owner, 2026-12-29). It deletes nothing, so skipping is harmless.
 */
export function StartNewDialog({ locale, storage, competition, onContinue, onClose }: StartNewDialogProps) {
  const t = projectTexts(locale);
  const [saving, setSaving] = useState(false);
  if (saving) {
    return (
      <SaveProjectDialog locale={locale} storage={storage} competitionId={competition.id} onContinue={() => onContinue()} onClose={() => setSaving(false)} />
    );
  }
  return (
    <Frame
      name="start-new"
      title={t('startNew.title')}
      onEscape={onClose}
      actions={(
        <>
          <CancelButton label={t('action.cancel')} onClick={onClose} />
          <Button data-action="skip" startIcon={<ArrowForward />} onClick={onContinue}>{t('startNew.skip')}</Button>
          <Button ref={focusInPlace} data-action="save-first" variant="contained" startIcon={<ArchiveOutlined />} onClick={() => setSaving(true)}>{t('startNew.save')}</Button>
        </>
      )}
    >
      <Line>{t('startNew.body', { name: competition.name })}</Line>
      <Line>{t('startNew.stays')}</Line>
    </Frame>
  );
}
