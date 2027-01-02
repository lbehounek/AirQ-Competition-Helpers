/**
 * Answers of Google, checked before anything else uses them. What comes from Drive is not
 * ours: another program, or a person with the file, could have written any of it.
 */
import { DriveError, type BackupOrigin, type BackupProps, type DriveAbout, type DriveFailure, type DriveFile } from './types';
import { isCode } from './names';

export const FOLDER_TYPE = 'application/vnd.google-apps.folder';

/** The fields asked for with every file. Nothing that is not used. */
export const FILE_FIELDS = 'id,name,mimeType,size,modifiedTime,trashed,shared,ownedByMe,driveId,headRevisionId,inheritedPermissionsDisabled,appProperties';
export const ABOUT_FIELDS = 'user(emailAddress,permissionId),storageQuota(limit,usage)';

/** Ids of Drive are letters, digits, `-` and `_`. Anything else never goes into an address. */
export const isDriveId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{8,128}$/.test(value);

const bad = (what: string): DriveError => new DriveError('bad-answer', what);
const text = (value: unknown, longest: number): string | undefined =>
  typeof value === 'string' && value.length <= longest ? value : undefined;

/** A number Google writes as a text of digits. */
function count(value: unknown): number | undefined {
  if (typeof value !== 'string' || !/^\d{1,16}$/.test(value)) return undefined;
  return Number(value);
}

/** Our private fields; each one that is not what we write is left out. */
function props(raw: unknown): Partial<BackupProps> {
  const fields = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const from = fields.from === 'web' || fields.from === 'windows' ? (fields.from as BackupOrigin) : undefined;
  return {
    ...(isCode(fields.code) ? { code: fields.code } : {}),
    ...(text(fields.name, 124) !== undefined ? { name: fields.name as string } : {}),
    ...(typeof fields.format === 'string' && /^\d{1,4}$/.test(fields.format) ? { format: fields.format } : {}),
    ...(from ? { from } : {}),
    ...(typeof fields.run === 'string' && /^[0-9a-f]{8,64}$/.test(fields.run) ? { run: fields.run } : {}),
  };
}

/** One file of an answer. Throws `bad-answer` when a field we act on is missing or wrong. */
export function driveFile(raw: unknown): DriveFile {
  const file = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  if (!isDriveId(file.id)) throw bad('file-id');
  const isFolder = file.mimeType === FOLDER_TYPE;
  const size = isFolder ? 0 : count(file.size);
  const modifiedTime = text(file.modifiedTime, 40);
  if (size === undefined || modifiedTime === undefined || Number.isNaN(Date.parse(modifiedTime))) throw bad('file-fields');
  // Asked for in every request. Missing would read as "not in the bin", which is what
  // deleting a competition from the computer relies on.
  if (typeof file.trashed !== 'boolean') throw bad('file-trashed');
  return {
    id: file.id,
    name: text(file.name, 400) ?? '',
    isFolder,
    size,
    modifiedTime,
    trashed: file.trashed,
    // Only what says "private" in so many words counts as private.
    exposed: file.shared !== false || file.ownedByMe !== true || file.driveId !== undefined,
    limited: file.inheritedPermissionsDisabled === true,
    revision: text(file.headRevisionId, 200) ?? null,
    props: props(file.appProperties),
  };
}

export function driveAbout(raw: unknown): DriveAbout {
  const { user, storageQuota } = (typeof raw === 'object' && raw !== null ? raw : {}) as { user?: Record<string, unknown>; storageQuota?: Record<string, unknown> };
  const accountId = text(user?.permissionId, 64);
  const usage = count(storageQuota?.usage);
  if (!accountId || usage === undefined) throw bad('about');
  // No limit in the answer means an account without one; a limit that is no number does not.
  const limit = storageQuota?.limit === undefined ? null : count(storageQuota.limit);
  if (limit === undefined) throw bad('about-limit');
  return { accountId, email: text(user?.emailAddress, 320) ?? '', limit, usage };
}

/** Google's reason for an error, if the answer has one in the documented place. */
export function reasonOf(body: unknown): string | undefined {
  const reason = (body as { error?: { errors?: Array<{ reason?: unknown }> } } | null)?.error?.errors?.[0]?.reason;
  return typeof reason === 'string' && /^[A-Za-z]{1,60}$/.test(reason) ? reason : undefined;
}

/** What a failed answer means for the app. */
export function failureOf(status: number, reason: string | undefined): DriveFailure {
  if (status === 401) return 'sign-in';
  if (status === 404 || status === 410) return 'gone';
  if (reason === 'storageQuotaExceeded') return 'full';
  if (status === 429 || status >= 500 || reason === 'rateLimitExceeded' || reason === 'userRateLimitExceeded') return 'busy';
  return 'refused';
}
