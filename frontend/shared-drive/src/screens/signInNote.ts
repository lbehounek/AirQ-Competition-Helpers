import type { SignInResult } from '../types';
import type { SignInNote } from './BackupCard';

/**
 * What to say after a sign-in that changed nothing. Null when there is nothing to say:
 * the user closed Google's window or pressed Cancel, and knows it.
 */
export function noteOf(result: SignInResult): SignInNote | null {
  if (result.status === 'blocked') return 'blocked';
  if (result.status === 'denied') return 'denied';
  if (result.status === 'failed') return result.kind === 'offline' || result.kind === 'library' ? 'offline' : 'failed';
  return null;
}
