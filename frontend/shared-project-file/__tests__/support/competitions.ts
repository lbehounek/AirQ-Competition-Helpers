/**
 * Two competitions with everything the apps can store. `sessionFields.test.ts` checks
 * that no field of the format is missing here, so a round trip really covers all.
 */
import { saveCompetitionsIndex, type CompetitionMetadata } from '@airq/competitions';
import type { SafeReadStorage } from '@airq/shared-storage';
import {
  answerSearch, appendPoint, chooseWay, courseChecksum, drawingToGeojson, EMPTY_DRAWING, movePoint, openSearches, setScenic, settled,
  type CourseDrawing,
} from '../../../shared-route-network/src/index.ts';

/** A picture with recognisable content; only its first bytes are real. */
export function picture(type: 'jpg' | 'png', seed: number, size = 3000): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(size);
  for (let i = 0, x = seed * 7919 + 1; i < size; i++) {
    x = (x * 48271) % 2147483647;
    bytes[i] = x & 0xff;
  }
  bytes.set(type === 'jpg' ? [0xff, 0xd8, 0xff, 0xe1] : [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return bytes;
}

export interface StoredCompetition {
  entry: CompetitionMetadata;
  editor?: Record<string, unknown>;
  map?: Record<string, unknown>;
  /** Files next to the map's session. */
  routes?: Record<string, unknown>;
  mapPicks?: Record<string, unknown>;
  photos: Record<string, Uint8Array<ArrayBuffer>>;
}

const line = (...coordinates: Array<Array<number | null>>) => ({
  type: 'Feature',
  properties: { name: 'Trať „A“', 'stroke-width': 2 },
  geometry: { type: 'LineString', coordinates },
});
const collection = (...features: object[]) => ({ type: 'FeatureCollection', features });

const canvas = (extra: object = {}) => ({
  position: { x: -12.5, y: 0.000123 },
  scale: 1.37,
  brightness: -15,
  contrast: 1.25,
  sharpness: 0.5,
  whiteBalance: { temperature: 12, tint: -3, auto: false },
  labelPosition: 'bottom-right',
  ...extra,
});

/** One photo of the editor. */
function photo(sessionId: string, id: string, extra: object = {}) {
  return { id, sessionId, url: '', filename: `${id}.JPG`, label: '', canvasState: canvas(), ...extra };
}

const KML = '<?xml version="1.0" encoding="UTF-8"?>\r\n<kml><Placemark><name>Příliš žluťoučký kůň</name></Placemark></kml>\n';

/** A rally in the middle of the work: both modes, tray, rejected photos, a set break. */
export function rally(id = 'comp-1767000000000-rallye'): StoredCompetition {
  const session = 'session-1767000000000-abc123';
  const shared = 'pm-11111111-2222-3333-4444-555555555555';
  const turning = 'pm-22222222-2222-3333-4444-555555555555';
  const onlyMap = 'pm-33333333-2222-3333-4444-555555555555';
  const track = [
    photo(session, shared, {
      label: 'A',
      labelUpdatedAt: '2026-06-01T10:00:00.000Z',
      flag: 'pick-track',
      gps: {
        capturedAt: { lng: 14.123456789, lat: 49.987654321, altitude: 412.5 },
        subjectAt: { lng: 14.1235, lat: 49.9877 },
        timestamp: '2026-05-31T08:15:30',
      },
      contentHash: 'a'.repeat(64),
      canvasState: canvas({ circle: { x: 10, y: 20, radius: 33.3, color: 'yellow', visible: true } }),
    }),
    photo(session, 'photo-1767000000001-x1y2z3', { label: 'B', uploadedAt: '2026-06-01T09:00:00.000Z', canvasState: canvas({ circle: null }) }),
  ];
  const sets = { set1: { title: 'SP - TP3', photos: track }, set2: { title: 'TP3 - FP "večer" / <b>', photos: [] } };
  return {
    entry: {
      id,
      name: 'Rallye „Žďár“ 1/2 "finále"',
      discipline: 'rally',
      createdAt: '2026-05-30T07:00:00.000Z',
      lastModified: '2026-06-02T07:00:00.000Z',
      photoCount: 2,
      isActive: true,
      workingDir: 'C:\\Users\\example\\Soutěže',
    },
    editor: {
      id: session,
      version: 57,
      createdAt: '2026-05-30T07:00:00.000Z',
      updatedAt: '2026-06-02T07:00:00.000Z',
      mode: 'track',
      competition_name: 'Rallye „Žďár“ 1/2 "finále"',
      sets,
      setsTrack: structuredClone(sets),
      setsTurning: {
        set1: {
          title: '',
          photos: [
            photo(session, turning, { label: 'TP1', flag: 'pick-turning' }),
            photo(session, 'placeholder-1767000000002-q', { filename: 'Bez fotky', isPlaceholder: true }),
          ],
        },
        set2: { title: '', photos: [] },
      },
      candidates: {
        photos: [
          photo(session, 'photo-1767000000003-rejected', { flag: 'reject' }),
          photo(session, 'photo-1767000000004-png', { filename: 'Snímek č. 4.png', flag: 'neutral', returnedFromSet2: true }),
        ],
      },
      layoutMode: 'portrait',
      mapLabels: ['C', 'D'],
      mapMarkerLabels: ['E'],
      mapNotMeasured: [shared],
      mapPicks: [
        { photoId: shared, sent: true, wanted: 'set2', applied: 'set2', filename: 'Kostel svatého Jiří' },
        { photoId: turning, sent: false, point: 3, pointLabel: 'TP3' },
      ],
    },
    map: {
      id,
      version: 212,
      createdAt: '2026-05-30T07:00:00.000Z',
      updatedAt: '2026-06-02T07:00:00.000Z',
      mapStyleId: 'mapy-aerial',
      discipline: 'rally',
      use1NmAfterSp: true,
      // `null` for an unknown altitude is what real files have.
      geojson: collection(line([14.1, 49.9, null], [14.2, 49.95, 0])),
      leftSegments: collection(line([14.1, 49.91], [14.2, 49.96])),
      rightSegments: collection(line([14.1, 49.89], [14.2, 49.94])),
      gates: collection(line([14.1, 49.89], [14.1, 49.91])),
      points: collection({ type: 'Feature', properties: { role: 'SP' }, geometry: { type: 'Point', coordinates: [14.1, 49.9] } }),
      exactPoints: collection(),
      originalKmlFile: 'original-kml-2.json',
      markers: [
        {
          id: 'm1',
          lng: 14.1235,
          lat: 49.9877,
          name: `${shared}.JPG`,
          displayName: 'Kostel svatého Jiří',
          label: 'A',
          labelUpdatedAt: '2026-06-01T10:00:00.000Z',
          capturedAt: { lng: 14.123456789, lat: 49.987654321, altitude: 412.5, timestamp: '2026-05-31T08:15:30' },
          photoId: shared,
          flag: 'pick-track',
          contentHash: 'a'.repeat(64),
        },
        {
          id: 'm2', lng: 14.15, lat: 49.92, name: 'IMG_10.JPG', photoId: turning, flag: 'pick-turning',
          capturedAt: { lng: 14.15, lat: 49.92 },
        },
        { id: 'm3', lng: 14.16, lat: 49.93, name: 'IMG_9.JPG', photoId: onlyMap, flag: 'reject', label: 'C' },
        { id: 'm4', lng: 14.17, lat: 49.94, name: 'jen bod', label: 'E' },
      ],
      groundMarkers: [{ id: 'g1', lng: 14.18, lat: 49.95, type: 'LETTER_A' }],
      noGpsPhotos: [{
        photoId: 'pm-44444444-2222-3333-4444-555555555555',
        filename: 'bez-gps.png',
        displayName: 'Rybník',
        timestamp: '2026-05-31T08:20:00',
        contentHash: 'b'.repeat(64),
      }],
      noGpsTrayOpen: false,
      setBreakWaypointName: 'TP3',
    },
    routes: { 'original-kml-2.json': { text: KML }, 'original-kml.json': { text: 'the one before' } },
    mapPicks: {
      version: 1,
      updatedAt: '2026-06-02T07:00:00.000Z',
      picks: [
        { photoId: shared, filename: 'Kostel svatého Jiří', flag: 'pick-track', label: 'A', set: 'set1' },
        { photoId: turning, filename: 'IMG_10.JPG', flag: 'pick-turning', set: 'set2', point: 3, pointLabel: 'TP3' },
      ],
      otherLabels: {},
      markerLabels: ['E'],
    },
    photos: {
      [shared]: picture('jpg', 1),
      [turning]: picture('jpg', 2),
      [onlyMap]: picture('jpg', 3),
      'pm-44444444-2222-3333-4444-555555555555': picture('png', 4),
      'photo-1767000000001-x1y2z3': picture('jpg', 5),
      'photo-1767000000003-rejected': picture('jpg', 6),
      'photo-1767000000004-png': picture('png', 7),
      // Left over from a deleted photo: nobody refers to it.
      'photo-1700000000000-orphan': picture('jpg', 8),
    },
  };
}

/**
 * A precision competition, created today, with a session of the map from an older version.
 * The user has removed the photo of the map in the editor.
 */
export function precision(id = 'comp-1768000000000-presne'): StoredCompetition {
  const session = 'session-1768000000000-def456';
  const sets = {
    set1: { title: '', photos: [photo(session, 'photo-1768000000001-a', { label: '1' })] },
    set2: { title: '', photos: [] },
  };
  return {
    entry: {
      id,
      name: 'Přesné létání',
      discipline: 'precision',
      createdAt: '2026-07-01T07:00:00.000Z',
      lastModified: '2026-07-01T07:00:00.000Z',
      photoCount: 1,
      isActive: true,
    },
    editor: {
      id: session,
      version: 3,
      createdAt: '2026-07-01T07:00:00.000Z',
      updatedAt: '2026-07-01T08:00:00.000Z',
      mode: 'turningpoint',
      competition_name: 'Přesné létání',
      sets,
      removedMapPhotos: [photo(session, 'pm-old', { filename: 'old.jpg', keptOff: 'track' })],
    },
    map: {
      id,
      version: 9,
      createdAt: '2026-07-01T07:00:00.000Z',
      updatedAt: '2026-07-01T08:00:00.000Z',
      baseStyle: 'satellite',
      discipline: 'precision',
      use1NmAfterSp: false,
      geojson: null,
      leftSegments: null,
      rightSegments: null,
      gates: null,
      points: null,
      exactPoints: null,
      originalKmlFile: null,
      markers: [{ id: 'm1', lng: 15, lat: 50, name: 'old.jpg', photoId: 'pm-old', flag: 'pick' }],
      groundMarkers: [],
      noGpsPhotos: [],
    },
    photos: { 'photo-1768000000001-a': picture('jpg', 21), 'pm-old': picture('jpg', 22) },
  };
}

/** Ultralights of class A, with a sign only they have and the rules of LAA in the unfinished course. */
export function ultralights(id = 'comp-1771000000000-ultralehka'): StoredCompetition {
  const competition = drawn(id);
  const map = competition.map as { groundMarkers: object[]; drawingDraft: CourseDrawing };
  return {
    ...competition,
    entry: { ...competition.entry, discipline: 'ul', ulClass: 'A' },
    map: {
      ...competition.map!, discipline: 'ul', ulClass: 'A',
      groundMarkers: [...map.groundMarkers, { id: 'g-hash', lng: 14.2, lat: 49.9, type: 'HASH' }],
      drawingDraft: { ...map.drawingDraft, rules: { kind: 'laa' } },
    },
  };
}

/** Four points, along a river, straight and along the track of a file. */
function drawing(): CourseDrawing {
  const places = [[14.1, 49.9], [14.2, 49.95], [14.3, 49.9], [14.4, 49.95]] as const;
  const points = places.reduce((made, at, i) => appendPoint(made, { id: `p${i}`, at }), EMPTY_DRAWING);
  const river = chooseWay(points, 0, { along: 'water', points: [[14.1, 49.9], [14.15, 49.94], [14.2, 49.95]] }, '2026-12');
  const own = chooseWay(river, 2, { along: 'own', points: [[14.35, 49.91]], source: 'Mapa „Žďár“' });
  return { ...own, rules: { kind: 'fai', discipline: 'rally' } };
}

/**
 * The rally with a drawn course, so without a KML, and an unfinished change of it: one
 * point elsewhere, a leg nobody has searched yet, and one that found no map data.
 */
export function drawn(id = 'comp-1769000000000-kreslena'): StoredCompetition {
  const { routes: _routes, ...competition } = rally(id);
  const applied = drawing();
  const { geojson } = drawingToGeojson(settled(applied)!, null);
  const course = courseChecksum(geojson);
  const moved = movePoint(chooseWay({ ...applied, course }, 1, { along: 'road', points: [] }), 'p1', [14.21, 49.96]);
  const unanswered = answerSearch(moved, openSearches(moved)[1], 'noData');
  const drawingDraft: CourseDrawing = {
    ...setScenic(unanswered, 2, true),
    points: unanswered.points.map((point, i) => ({ ...point, name: ['SP', 'CP 1 A', 'CP 3', 'FP'][i] })),
    rules: {
      kind: 'own',
      limits: { legMinNm: 5, legMaxNm: null, legsMin: 2, legsMax: 16, totalMinNm: null, totalMaxNm: 99.5, turnMax: 135, straightOnly: false },
    },
  };
  return {
    ...competition,
    map: { ...competition.map!, geojson, originalKmlFile: null, drawing: { ...applied, course }, drawingDraft },
  };
}

/** Name and time of the variants of `withVariants`, in the order of the list. */
export const VARIANTS = [
  { id: 'v-8f3k2a', name: 'A – po silnici', savedAt: '2027-01-01T14:02:11.000Z' },
  { id: 'v-9c1d0b', name: 'B – podél „trati“', savedAt: '2027-01-01T15:30:00.000Z' },
];

/** The drawn competition with two variants: a finished one, and one with legs nobody has searched yet. */
export function withVariants(id = 'comp-1770000000000-varianty'): StoredCompetition {
  const competition = drawn(id);
  const { drawing: used, drawingDraft: draft } = competition.map as { drawing: CourseDrawing; drawingDraft: CourseDrawing };
  const variants = [used, draft].map((made, i) => ({ ...VARIANTS[i], drawing: { ...made, course: null } }));
  return { ...competition, routes: { 'variants.json': { version: 1, open: VARIANTS[1].id, variants } } };
}

/** Put competitions into the storage the way the apps do, the last one open. */
export async function store(storage: SafeReadStorage, ...competitions: StoredCompetition[]): Promise<void> {
  const { root } = await storage.init();
  const all = await storage.getDirectoryHandle(root, 'competitions', { create: true });
  for (const { entry, editor, map, routes, mapPicks, photos } of competitions) {
    const dir = await storage.getDirectoryHandle(all, entry.id, { create: true });
    const photosDir = await storage.getDirectoryHandle(dir, 'photos', { create: true });
    for (const [id, bytes] of Object.entries(photos)) {
      await storage.savePhotoFile(photosDir, id, new File([bytes], id, { type: bytes[0] === 0xff ? 'image/jpeg' : 'image/png' }));
    }
    if (editor) await storage.writeJSON(dir, 'session.json', editor);
    if (map) {
      const mapDir = await storage.getDirectoryHandle(dir, 'corridors', { create: true });
      await storage.writeJSON(mapDir, 'session.json', map);
      for (const [name, content] of Object.entries(routes ?? {})) await storage.writeJSON(mapDir, name, content);
    }
    if (mapPicks) await storage.writeJSON(dir, 'map-picks.json', mapPicks);
  }
  const active = competitions.at(-1)?.entry.id ?? null;
  await saveCompetitionsIndex(storage, { root, competitionsDir: all }, {
    competitions: competitions.map(({ entry }) => ({ ...entry, isActive: entry.id === active })),
    activeCompetitionId: active,
    version: 1,
  });
}
