import { Button } from '@mui/material';
import Home from '@mui/icons-material/Home';
import SystemUpdateAlt from '@mui/icons-material/SystemUpdateAlt';
import { Actions, Message } from './FullScreenMessage';
import { shellText, type ShellLocale } from './texts';

interface Props {
  locale: ShellLocale;
  /** The Windows app is updated by installing, the web by loading the page again. */
  isWindows: boolean;
  /** Leave for the start page. Nothing is open here, so nothing has to be saved. */
  onGoHome: () => void;
}

/**
 * Shown instead of a tool when the competition has a discipline this version does not know
 * (`isNewerDiscipline`).
 *
 * WHY a whole screen and not a notice over the tool: the tool would have to choose some
 * discipline to draw anything, and whatever it then saves (corridors, labels, sheet titles)
 * is written by the wrong rules into a competition a newer version made.
 */
export function NewerVersionScreen({ locale, isWindows, onGoHome }: Props) {
  const t = (key: Parameters<typeof shellText>[1]) => shellText(locale, key);
  return (
    <Message
      id="newer-version"
      icon={<SystemUpdateAlt color="primary" sx={{ fontSize: 56 }} />}
      title={t('newerTitle')}
      body={t(isWindows ? 'newerBodyWindows' : 'newerBody')}
    >
      <Actions>
        <Button variant="contained" startIcon={<Home />} onClick={onGoHome}>{t('tabHome')}</Button>
      </Actions>
    </Message>
  );
}
