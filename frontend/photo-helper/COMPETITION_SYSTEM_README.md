# Competition Versioning System

## Overview

Each competition keeps its own photos and settings. The editor works with the ONE
open competition; since 2026-12-28 competitions are listed, created, renamed and
deleted on the start page only. The editor had the same controls with slightly
different behaviour, and the two places caused bugs (PAR-PH-12, PAR-PH-N03).

## Key Features

✅ **Competition-based Sessions**: Each competition maintains its own photos and settings  
✅ **Auto-migration**: Existing sessions automatically become "Competition 1"  
✅ **Storage Monitoring**: Real-time storage usage warnings and limits  
✅ **I18n Support**: Multi-language competition names (EN: Competition, CS: Soutěž)  
✅ **One source for the name**: `competitions-index.json`. The editor reads it (bar and PDF) and never writes it back  

## Architecture

### Core Components

```
src/
├── types/competition.ts          # Type definitions
├── services/
│   ├── competitionService.ts     # OPFS competition management  
│   └── migrationService.ts       # Legacy session migration
└── hooks/
    └── useCompetitionSystem.ts   # Main hook integrating all functionality
```

### OPFS Storage Structure

```
OPFS Root/
├── competitions-index.json      # Metadata for all competitions
└── competitions/
    ├── comp-xxx-yyy/
    │   ├── session.json         # Competition session data
    │   └── photos/              # Photos for this competition
    └── comp-zzz-www/
        ├── session.json
        └── photos/
```

## Migration Process

### Automatic Migration
- **Trigger**: First app load after implementation
- **Detection**: Checks if competitions exist; if not, looks for legacy session
- **Process**: Converts existing session to "Competition 1" / "Soutěž 1"
- **Cleanup**: Removes old session directory after successful migration
- **Fallback**: Creates empty first competition if no legacy session found

### Migration Examples

```
Before: /sessions/session-123/session.json + photos/
After:  /competitions/comp-456/session.json + photos/
```

## Storage Management

### Warnings
- At 80% of the browser's storage the editor shows a warning above the sheets.

### Size Estimation
- **Session Metadata**: ~10KB per competition
- **Photos**: Actual file size tracked for accurate storage reporting

## API Reference

### useCompetitionSystem Hook

```typescript
interface UseCompetitionSystemResult {
  // Current state
  currentCompetition: Competition | null;
  competitions: CompetitionMetadata[];
  loading: boolean;
  error: string | null;
  
  // Competition management  
  createNewCompetition: (name?: string) => Promise<void>;
  switchToCompetition: (id: string) => Promise<void>;
  deleteCompetition: (id: string) => Promise<void>;
  
  // Session operations (same API as usePhotoSessionOPFS)
  session: ApiPhotoSession | null;
  addPhotosToSet: (files: File[], setKey: 'set1' | 'set2') => Promise<void>;
  removePhoto: (setKey: 'set1' | 'set2', photoId: string) => Promise<void>;
  updatePhotoState: (setKey: 'set1' | 'set2', photoId: string, canvasState: any) => Promise<void>;
  // ... all existing session operations
  
  // Storage
  storageStats: StorageStats | null;
  saveStatus: 'idle' | 'saving' | 'saved' | 'failed'; // for the bar at the top
}
```
