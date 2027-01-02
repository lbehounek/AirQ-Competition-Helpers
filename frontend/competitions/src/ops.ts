import { isUlClass, type UlClass } from '@airq/shared-discipline';
import type {
  CompetitionMetadata,
  CompetitionsIndex,
  Discipline,
} from './types';
import {
  DEFAULT_DISCIPLINE,
  VALID_DISCIPLINES,
} from './constants';

export interface CreateMetadataOptions {
  name: string;
  discipline?: Discipline;
  /** Stored only with the discipline `ul`, which alone has classes. */
  ulClass?: UlClass;
  now?: string;
  id?: string;
}

export interface TimestampOptions {
  now?: string;
}

function generateId(): string {
  return `comp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function isValidDiscipline(value: unknown): value is Discipline {
  return typeof value === 'string' && (VALID_DISCIPLINES as readonly string[]).indexOf(value) !== -1;
}

export function createMetadata(options: CreateMetadataOptions): CompetitionMetadata {
  const name = options.name;
  const discipline = options.discipline === undefined ? DEFAULT_DISCIPLINE : options.discipline;
  const now = options.now || new Date().toISOString();
  const id = options.id || generateId();

  if (typeof name !== 'string' || name.length === 0) {
    throw new Error('createMetadata: name (non-empty string) is required');
  }
  if (!isValidDiscipline(discipline)) {
    throw new Error(
      `createMetadata: invalid discipline "${String(discipline)}" (expected one of: ${VALID_DISCIPLINES.join(', ')})`,
    );
  }

  return {
    id,
    name,
    discipline,
    ...(discipline === 'ul' && isUlClass(options.ulClass) ? { ulClass: options.ulClass } : {}),
    createdAt: now,
    lastModified: now,
    photoCount: 0,
    isActive: true,
  };
}

export function addCompetition(
  index: CompetitionsIndex,
  metadata: CompetitionMetadata,
): CompetitionsIndex {
  const others = index.competitions.map((c) => ({ ...c, isActive: false }));
  const incoming = { ...metadata, isActive: true };
  return {
    competitions: others.concat([incoming]),
    activeCompetitionId: incoming.id,
    version: index.version,
  };
}

export function removeCompetition(
  index: CompetitionsIndex,
  id: string,
): { index: CompetitionsIndex; newActiveId: string | null } {
  const remaining = index.competitions.filter((c) => c.id !== id);
  let activeCompetitionId: string | null = index.activeCompetitionId;

  if (activeCompetitionId === id) {
    if (remaining.length > 0) {
      activeCompetitionId = remaining[0].id;
      remaining[0] = { ...remaining[0], isActive: true };
    } else {
      activeCompetitionId = null;
    }
  }

  return {
    index: {
      competitions: remaining,
      activeCompetitionId,
      version: index.version,
    },
    newActiveId: activeCompetitionId,
  };
}

export function setActive(index: CompetitionsIndex, id: string): CompetitionsIndex {
  const found = index.competitions.find((c) => c.id === id);
  if (!found) {
    throw new Error(`setActive: competition not found: ${id}`);
  }
  const competitions = index.competitions.map((c) => ({ ...c, isActive: c.id === id }));
  return {
    competitions,
    activeCompetitionId: id,
    version: index.version,
  };
}

export function setDiscipline(
  index: CompetitionsIndex,
  id: string,
  discipline: Discipline,
  options?: TimestampOptions,
): CompetitionsIndex {
  const now = options?.now || new Date().toISOString();

  if (!isValidDiscipline(discipline)) {
    throw new Error(
      `setDiscipline: invalid discipline "${String(discipline)}" (expected one of: ${VALID_DISCIPLINES.join(', ')})`,
    );
  }
  const found = index.competitions.find((c) => c.id === id);
  if (!found) {
    throw new Error(`setDiscipline: competition not found: ${id}`);
  }
  const competitions = index.competitions.map((c) =>
    c.id === id ? { ...c, discipline, lastModified: now } : c,
  );
  return {
    competitions,
    activeCompetitionId: index.activeCompetitionId,
    version: index.version,
  };
}

/** Change the class of a competition of ultralights. Only what is checked changes with it, nothing printed. */
export function setUlClass(
  index: CompetitionsIndex,
  id: string,
  ulClass: UlClass,
  options?: TimestampOptions,
): CompetitionsIndex {
  if (!isUlClass(ulClass)) throw new Error(`setUlClass: invalid class "${String(ulClass)}"`);
  return touchCompetition(index, id, { ulClass }, options);
}

/** Longest competition name; the name fields of both platforms stop there too. */
export const MAX_NAME_LENGTH = 60;

/**
 * Rename a competition. The name is trimmed and cut like in the Windows app
 * (`desktop/lib/competitionLibrary.js`); an empty one is refused, because the
 * list would show a blank line.
 */
export function renameCompetition(
  index: CompetitionsIndex,
  id: string,
  name: string,
  options?: TimestampOptions,
): CompetitionsIndex {
  const trimmed = name.trim().slice(0, MAX_NAME_LENGTH);
  if (!trimmed) throw new Error('renameCompetition: the name must not be empty');
  return touchCompetition(index, id, { name: trimmed }, options);
}

export function touchCompetition(
  index: CompetitionsIndex,
  id: string,
  patch: Partial<Omit<CompetitionMetadata, 'id' | 'lastModified'>>,
  options?: TimestampOptions,
): CompetitionsIndex {
  const now = options?.now || new Date().toISOString();

  const found = index.competitions.find((c) => c.id === id);
  if (!found) {
    throw new Error(`touchCompetition: competition not found: ${id}`);
  }
  const competitions = index.competitions.map((c) =>
    c.id === id ? { ...c, ...(patch || {}), lastModified: now } : c,
  );
  return {
    competitions,
    activeCompetitionId: index.activeCompetitionId,
    version: index.version,
  };
}

export function emptyIndex(): CompetitionsIndex {
  return { competitions: [], activeCompetitionId: null, version: 1 };
}

/**
 * True iff an entry carries every field consumers dereference without checking.
 *
 * `discipline` and the numeric/boolean fields are deliberately NOT required:
 * they have safe defaults downstream, whereas a missing `id`/`name` or an
 * unparseable `createdAt` breaks rendering or date maths. Keep this aligned
 * with what `detectCleanupCandidates` and the UI actually read.
 *
 * @returns whether `v` is safe to expose as CompetitionMetadata.
 */
export function isCompetitionMetadata(v: unknown): v is CompetitionMetadata {
  if (!v || typeof v !== 'object') return false;
  const c = v as Record<string, unknown>;
  return (
    typeof c.id === 'string' && c.id.length > 0 &&
    typeof c.name === 'string' &&
    typeof c.createdAt === 'string' && !Number.isNaN(new Date(c.createdAt).getTime()) &&
    typeof c.lastModified === 'string'
  );
}

export function validateIndex(raw: unknown): CompetitionsIndex {
  if (!raw || typeof raw !== 'object') {
    return emptyIndex();
  }
  const r = raw as { competitions?: unknown; activeCompetitionId?: unknown; version?: unknown };
  // Validate the ELEMENTS, not just the container. This index is read back from
  // disk (OPFS / the desktop userData dir), so it can be truncated, corrupted or
  // hand-edited. Casting the array through unchecked hands every consumer a
  // value typed CompetitionMetadata that was never verified — and a single
  // malformed entry (say `name` as an object) then reaches the UI and throws
  // "Objects are not valid as a React child", white-screening the launcher with
  // no way back except editing storage by hand. Dropping bad entries degrades
  // instead: the user loses a broken row, not the whole app.
  const competitions = Array.isArray(r.competitions)
    ? r.competitions.filter(isCompetitionMetadata)
    : [];
  const activeCompetitionId =
    typeof r.activeCompetitionId === 'string' ? r.activeCompetitionId : null;
  const version = typeof r.version === 'number' ? r.version : 1;
  return { competitions, activeCompetitionId, version };
}
