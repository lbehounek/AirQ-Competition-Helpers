import { createWebAccount, createWindowsAccount, webClientId, type DriveAccount } from '@airq/shared-drive'
import { useDriveScreens, type DriveScreens, type DriveScreensOptions } from '@airq/shared-drive/screens'
import { offersDriveBackup } from '@airq/shared-platform'
import { platform } from './platform'

/**
 * The account for the backup to Google Drive, or null when this build has none: the web
 * gets the id of its Google client when it is built, the Windows app a client for its
 * main process, and without it the whole feature is not there. Nothing of Google's is
 * loaded or asked here; that happens after a click on sign-in.
 */
function account(): DriveAccount | null {
  if (platform.isDesktop) {
    const bridge = window.electronAPI?.drive
    if (!offersDriveBackup() || !bridge) return null
    // The language the page is shown in, for the page the browser ends on.
    return createWindowsAccount({ bridge, locale: () => (document.documentElement.lang === 'en' ? 'en' : 'cz') })
  }
  const clientId = webClientId()
  return clientId ? createWebAccount({ clientId }) : null
}

export const driveAccount = account()

/** An address of the privacy page given to the build, when it is one of the web. */
function privacyPageOf(address: unknown): string | undefined {
  return typeof address === 'string' && /^https:\/\/[a-z0-9.-]+\/[A-Za-z0-9./_-]*$/.test(address) ? address : undefined
}

/**
 * Where the privacy page is. The web has it as a page of its own; the Windows app links
 * to the one of the web, when its build was told where that is.
 */
export const PRIVACY_PAGE = platform.isDesktop ? privacyPageOf(import.meta.env.VITE_PRIVACY_PAGE) : '/privacy.html'

/** What the page gets when the feature is not there: nothing to show, nothing to do. */
const NOTHING: DriveScreens = {
  card: null,
  line: () => null,
  dialogs: null,
  isDialogOpen: false,
  backUp: () => {},
  tieOpened: async () => {},
  forgetPicked: () => {},
}

/**
 * The screens of the backup for the start page. Chosen once, when the page loads, so it
 * is the same hook at every render.
 */
export const useDrive: (options: Omit<DriveScreensOptions, 'account'>) => DriveScreens = driveAccount
  ? (options) => useDriveScreens({ ...options, account: driveAccount })
  : () => NOTHING
