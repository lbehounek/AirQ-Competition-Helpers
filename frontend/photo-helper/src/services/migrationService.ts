/**
 * Migration service to convert existing storage sessions to competition format
 * Works with both OPFS (web) and native filesystem (Electron)
 */

import type { ApiPhotoSession, ApiPhotoSet } from '../types/api';
import type { Competition } from '../types/competition';
import { competitionService } from './competitionService';
import {
  initStorage,
  getStorage,
  loadOrCreateSessionId,
} from '@airq/shared-storage';

export interface MigrationResult {
  migrated: boolean;
  competition?: Competition;
  message: string;
}

export class MigrationService {

  /**
   * Check if migration is needed and perform it
   */
  async performMigration(getDefaultCompetitionName: () => string): Promise<MigrationResult> {
    try {
      // Check if competitions already exist
      const index = await competitionService.getCompetitionsIndex();
      if (index.competitions.length > 0) {
        return {
          migrated: false,
          message: 'Competitions already exist, no migration needed'
        };
      }

      // Look for existing session in old format
      const existingSession = await this.findExistingSession();

      if (!existingSession) {
        return {
          migrated: false,
          message: 'No existing session found to migrate'
        };
      }

      // Create first competition from existing session
      // The name the user gave it, if any: the list is where every page reads the
      // name from, so a default there would replace it for good (2026-12-28).
      const name = existingSession.competition_name?.trim() || getDefaultCompetitionName();

      // Prepare session with proper mode-specific sets for migration
      const migratedSession = this.prepareMigratedSession(existingSession);

      const competition = await competitionService.createCompetition(name, migratedSession);

      // Clean up old session directory
      await this.cleanupOldSession();

      return {
        migrated: true,
        competition,
        message: `Successfully migrated existing session to "${name}"`
      };

    } catch (error) {
      console.error('Migration failed:', error);
      return {
        migrated: false,
        message: `Migration failed: ${error instanceof Error ? error.message : 'Unknown error'}`
      };
    }
  }

  /**
   * Prepare migrated session with proper mode-specific sets structure
   */
  private prepareMigratedSession(existingSession: ApiPhotoSession): ApiPhotoSession {
    // Deep clone to avoid mutating the original. `JSON.parse` returns `any`,
    // so pin the result back to the input's type: the source is already an
    // `ApiPhotoSession` and a JSON round-trip only drops `undefined`-valued
    // (i.e. optional) keys — it never changes the shape of what remains.
    const session: ApiPhotoSession = JSON.parse(JSON.stringify(existingSession));

    // Initialize mode-specific storage
    // Helpers to avoid shared references across buckets
    const makeEmptySet = (): ApiPhotoSet => ({ title: '', photos: [] });

    // Check if session already has mode-specific sets (from newer storage format)
    const hasExistingModeStorage = session.setsTrack || session.setsTurning;

    if (hasExistingModeStorage) {
      // Session already has mode-specific storage, preserve it
      session.setsTrack = session.setsTrack || { set1: makeEmptySet(), set2: makeEmptySet() };
      session.setsTurning = session.setsTurning || { set1: makeEmptySet(), set2: makeEmptySet() };
    } else {
      // Legacy session without mode-specific storage
      // Initialize mode-specific storage based on current mode
      if (session.mode === 'track') {
        // Current sets belong to track mode
        // Deep clone to avoid shared references
        const clonedSet1: ApiPhotoSet = JSON.parse(JSON.stringify(session.sets.set1));
        const clonedSet2: ApiPhotoSet = JSON.parse(JSON.stringify(session.sets.set2));
        session.setsTrack = { set1: clonedSet1, set2: clonedSet2 };
        session.setsTurning = { set1: makeEmptySet(), set2: makeEmptySet() };

        // Ensure track mode has proper default titles
        if (!session.setsTrack.set1.title || session.setsTrack.set1.title.trim() === '') {
          session.setsTrack.set1.title = 'SP - TPX';
          session.sets.set1.title = 'SP - TPX'; // Update active sets too
        }
        if (!session.setsTrack.set2.title || session.setsTrack.set2.title.trim() === '') {
          session.setsTrack.set2.title = 'TPX - FP';
          session.sets.set2.title = 'TPX - FP'; // Update active sets too
        }
      } else {
        // Current sets belong to turning point mode
        // Deep clone to avoid shared references
        const clonedSet1: ApiPhotoSet = JSON.parse(JSON.stringify(session.sets.set1));
        const clonedSet2: ApiPhotoSet = JSON.parse(JSON.stringify(session.sets.set2));
        session.setsTurning = { set1: clonedSet1, set2: clonedSet2 };
        session.setsTrack = {
          set1: { title: 'SP - TPX', photos: [] },
          set2: { title: 'TPX - FP', photos: [] }
        };
      }
    }

    return session;
  }

  /**
   * Find existing session in old storage format
   */
  private async findExistingSession(): Promise<ApiPhotoSession | null> {
    try {
      const storage = await initStorage();
      const sessionId = loadOrCreateSessionId();

      // Try to read from old sessions directory structure
      const { dir } = await storage.ensureSessionDirs(sessionId);
      const session = await storage.readJSON<ApiPhotoSession>(dir, 'session.json');

      if (!session) {
        return null;
      }

      // Validate session has meaningful data
      const hasPhotos = (
        session.sets.set1.photos.length > 0 ||
        session.sets.set2.photos.length > 0
      );

      const hasCustomName = (
        session.competition_name &&
        session.competition_name.trim() !== ''
      );

      // Only migrate if session has photos or custom competition name
      if (hasPhotos || hasCustomName) {
        return session;
      }

      return null;

    } catch (error) {
      console.warn('Could not find existing session:', error);
      return null;
    }
  }

  /**
   * Clean up old session directory after successful migration
   */
  private async cleanupOldSession(): Promise<void> {
    try {
      const storage = getStorage();
      const sessionId = loadOrCreateSessionId();

      // Delete the old session directory
      await storage.deleteSessionDir(sessionId);

      console.log('Old session directory cleaned up successfully');

    } catch (error) {
      console.warn('Could not clean up old session directory:', error);
      // Non-fatal error, migration was successful
    }
  }

  /**
   * Check if the app is running in legacy mode (needs migration)
   */
  async needsMigration(): Promise<boolean> {
    try {
      const index = await competitionService.getCompetitionsIndex();
      return index.competitions.length === 0;
    } catch {
      return true; // If we can't read index, assume migration needed
    }
  }
}

// Singleton instance
export const migrationService = new MigrationService();
