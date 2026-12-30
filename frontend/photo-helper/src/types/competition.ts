/**
 * Competition versioning system type definitions
 */

import type { ApiPhotoSession } from './api';

export interface Competition {
  id: string;
  name: string;                    // Competition name or fallback like "Competition 1"
  createdAt: string;              // ISO date string
  lastModified: string;           // ISO date string  
  photoCount: number;             // Total photos across all sets
  session: ApiPhotoSession;       // Complete session data
}

// The list belongs to every app; by path for the reason in TECH_DEBT #22.
export type { CompetitionMetadata, CompetitionsIndex } from '../../../competitions/src/types';

export interface StorageStats {
  usedBytes: number | null;
  quotaBytes: number | null;
  percentUsed: number | null;
  isLow: boolean;                 // >80% used
  isCritical: boolean;            // >95% used
}
