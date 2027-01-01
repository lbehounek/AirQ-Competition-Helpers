/** A stored competition, the stand-in for Google and a signed-in `DriveSend`, for one test. */
import type { SafeReadStorage } from '@airq/shared-storage';
import { BACKENDS, type Backend } from '../../../shared-project-file/__tests__/support/backends';
import { picture, rally, store, type StoredCompetition } from '../../../shared-project-file/__tests__/support/competitions';
import { backUp, driveHttp, type BackUpOptions, type BackUpResult, type DriveSend } from '../../src/index';
import { startFakeGoogle, type FakeGoogle } from '../../testing/index';

export const EMAIL = 'jana.novakova@example.com';
export const NAME = 'Plzeňský pohár 2027';
export const ID = rally().entry.id;

export interface Bench {
  fake: FakeGoogle;
  storage: SafeReadStorage;
  send: DriveSend;
  /** The token the requests go with; set to null to play an ended permission. */
  token: { value: string | null };
  /** Back up the competition, without waiting between tries. */
  backUp(options?: Partial<BackUpOptions>): Promise<BackUpResult>;
  dispose(): Promise<void>;
}

/** A rally with one photo of `photoBytes`, so that an upload has as many parts as a test needs. */
export function competition(photoBytes = 3000, id = ID): StoredCompetition {
  const stored = rally(id);
  const [first] = Object.keys(stored.photos);
  return { ...stored, entry: { ...stored.entry, name: NAME }, photos: { ...stored.photos, [first!]: picture('jpg', 1, photoBytes) } };
}

export async function bench({ backend = 'browser', photoBytes = 3000 }: { backend?: 'browser' | 'Windows'; photoBytes?: number } = {}): Promise<Bench> {
  const place: Backend = BACKENDS.find(({ name }) => name === backend)!.create();
  await store(place.storage, competition(photoBytes));
  const fake = await startFakeGoogle({ account: EMAIL });
  // The name of the competition must never be in an address, a header or the name of a file.
  fake.secrets.add(NAME);
  fake.secrets.add('Plze');
  const token = { value: fake.issueToken(EMAIL) as string | null };
  const send = driveHttp({ api: fake.url, token: () => token.value });
  return {
    fake,
    storage: place.storage,
    send,
    token,
    backUp: (options = {}) => backUp({ storage: place.storage, send, competitionId: ID, pause: async () => {}, ...options }),
    async dispose() {
      await fake.stop();
      place.dispose();
    },
  };
}

/** The successful result, or a failed test that says what came instead. */
export function backedUp(result: BackUpResult): Extract<BackUpResult, { status: 'backed-up' }> {
  if (result.status !== 'backed-up') throw new Error(`not backed up: ${JSON.stringify(result)}`);
  return result;
}
