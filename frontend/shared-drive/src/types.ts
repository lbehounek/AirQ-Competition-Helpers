/**
 * What the backup to Google Drive is made of. The web and the Windows app differ only in
 * `DriveAccount` (how somebody signs in) and `DriveSend` (who talks to Google); the rules
 * in `backUp.ts` are the same for both.
 */

/** Why a request to Google did not work, as far as the app acts on it. */
export type DriveFailure =
  /** The permission has ended; the user has to sign in again. */
  | 'sign-in'
  /** No connection, or it was cut. */
  | 'offline'
  /** The Drive is full. */
  | 'full'
  /** Too many requests or an error at Google; trying later may help. */
  | 'busy'
  /** The file or the upload is not there any more. */
  | 'gone'
  /** Google refused it for another reason. */
  | 'refused'
  /** The answer is not what the documentation describes. */
  | 'bad-answer';

/**
 * A failed request. `reason` is Google's own code (`storageQuotaExceeded`) or the number of
 * the answer, and nothing else: no name, address, id or token may get into a log through it.
 */
export class DriveError extends Error {
  override name = 'DriveError';
  readonly kind: DriveFailure;
  readonly reason: string;
  constructor(kind: DriveFailure, reason: string) {
    super(`Drive: ${kind} (${reason})`);
    this.kind = kind;
    this.reason = reason;
  }
}

/** Where a backup was sent from. */
export type BackupOrigin = 'web' | 'windows';

/** The private fields of a backup on Drive. No other app, and no person in Drive, sees them. */
export interface BackupProps {
  /** The four characters in the name of the file, by which a person matches it. */
  code: string;
  /** Name of the competition, cut to fit. Never in the name of the file. */
  name: string;
  /** Version of the file format, to refuse a newer one before downloading it. */
  format: string;
  from: BackupOrigin;
  /** A new random text for every upload: tells whose content the file holds. */
  run: string;
}

/** A file or folder on Drive, after every field was checked. */
export interface DriveFile {
  id: string;
  name: string;
  isFolder: boolean;
  /** Bytes; 0 for a folder. */
  size: number;
  modifiedTime: string;
  trashed: boolean;
  /** Anybody else can see it: shared, not ours, or in a shared drive. */
  exposed: boolean;
  /** A folder set to limited access: moved into a shared one, others cannot open it. */
  limited: boolean;
  revision: string | null;
  /** Empty for what is not ours. */
  props: Partial<BackupProps>;
}

/** Who is signed in and how much room there is. */
export interface DriveAbout {
  /** Google's number of the account. Stored with a backup instead of the e-mail. */
  accountId: string;
  email: string;
  /** Null for an account without a limit. */
  limit: number | null;
  usage: number;
}

/** An upload in progress. Only who made it knows the address behind it. */
export type UploadId = string;

export type PartAnswer =
  /** `received` bytes are there; go on from that byte. */
  | { status: 'more'; received: number }
  | { status: 'done'; file: DriveFile };

/** Where an upload goes: over an existing backup, or as a new file into the folder. */
export type UploadTarget = { fileId: string } | { folderId: string; name: string };

/**
 * Everything the app can ask Drive for. A closed list on purpose: there is no request for
 * sharing, so no mistake elsewhere can share a competition. Every call rejects with a
 * `DriveError`.
 */
export interface DriveSend {
  about(): Promise<DriveAbout>;
  /** One page of our backups or of our folders, those in the bin left out. */
  list(kind: 'backup' | 'folder', pageToken?: string): Promise<{ files: DriveFile[]; next?: string }>;
  /** Null when it is not there, or not ours to see. */
  read(fileId: string): Promise<DriveFile | null>;
  createFolder(name: string): Promise<DriveFile>;
  /** Set a folder to limited access. False when Google does not allow it. */
  limitFolder(folderId: string): Promise<boolean>;
  start(target: UploadTarget, size: number, props: BackupProps): Promise<UploadId>;
  sendPart(upload: UploadId, from: number, bytes: Uint8Array<ArrayBuffer>, total: number): Promise<PartAnswer>;
  /** How much of an upload has arrived. */
  ask(upload: UploadId, total: number): Promise<PartAnswer>;
  /** Move to the bin of Drive, where it stays for 30 days. */
  trash(fileId: string): Promise<void>;
  /** Bytes `from` to `to` (exclusive) of a backup. */
  downloadPart(fileId: string, from: number, to: number): Promise<Uint8Array<ArrayBuffer>>;
}

export type AccountState =
  | { status: 'signed-out' }
  /** Google's window is open, or the answer is being checked. */
  | { status: 'signing-in' }
  | { status: 'signed-in'; about: DriveAbout };

/** How a sign-in ended. Only `signed-in` changes anything. */
export type SignInResult =
  | { status: 'signed-in'; about: DriveAbout }
  /** The user closed Google's window or pressed Cancel here. */
  | { status: 'cancelled' }
  /** The browser did not open the window; a second click will. */
  | { status: 'blocked' }
  /** The user said no, or left the permission for Drive unticked. */
  | { status: 'denied' }
  | { status: 'failed'; kind: DriveFailure | 'library'; reason: string };

/** Signing in and out; a different one for the web and for Windows. */
export interface DriveAccount {
  getState(): AccountState;
  /** Calls `listener` after every change; returns what stops it. */
  subscribe(listener: () => void): () => void;
  /** Call it straight from a click: browsers open Google's window only then. Never rejects. */
  signIn(options?: { remember?: boolean }): Promise<SignInResult>;
  /** Stop waiting for Google's window. */
  cancelSignIn(): void;
  /** Forget the permission on this computer. Google keeps it for the other ones. */
  signOut(): Promise<void>;
  /** End the permission at Google, for every computer. False when Google did not confirm. */
  disconnect(): Promise<boolean>;
  /** Windows only: whether "stay signed in" can be offered, and whether it is on. */
  remembers?: { available: boolean; on: boolean };
  send: DriveSend;
}
