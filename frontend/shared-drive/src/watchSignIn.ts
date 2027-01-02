/** Noticing that Google no longer accepts the sign-in. */
import { DriveError, type DriveSend } from './types';

/**
 * `send` that calls `onSignedOut` whenever Google answers that the permission has ended
 * (the hour is over, or the user removed the access in the account's settings). The
 * error still reaches the caller; the screens then show "sign in again" by themselves.
 */
export function watchSignIn(send: DriveSend, onSignedOut: () => void): DriveSend {
  const watched = <Args extends unknown[], Result>(call: (...args: Args) => Promise<Result>) =>
    async (...args: Args): Promise<Result> => {
      try {
        return await call(...args);
      } catch (error) {
        if (error instanceof DriveError && error.kind === 'sign-in') onSignedOut();
        throw error;
      }
    };
  return {
    about: watched(send.about),
    list: watched(send.list),
    read: watched(send.read),
    createFolder: watched(send.createFolder),
    limitFolder: watched(send.limitFolder),
    start: watched(send.start),
    sendPart: watched(send.sendPart),
    ask: watched(send.ask),
    trash: watched(send.trash),
    downloadPart: watched(send.downloadPart),
  };
}
