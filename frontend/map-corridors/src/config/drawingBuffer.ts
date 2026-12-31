/**
 * WebGL context options shared by every map this app constructs.
 *
 * Keep the WebGL backing store readable after a frame is composited, for BOTH
 * renderers this one source has to serve.
 *
 * mapbox-gl (desktop with a Mapbox token) takes `preserveDrawingBuffer` as a
 * top-level MapOption. maplibre-gl v6 (web, and desktop without a token) does
 * NOT — it moved every context attribute into `canvasContextAttributes`, and
 * silently DROPS the top-level flag, so the web build was constructing its
 * canvas without it while the code plainly asked for it. That flag is exactly what makes `getCanvas()` readable for the PNG/PDF
 * export in mapCapture.
 *
 * Passing both keys is deliberate: each renderer ignores the other's, so nobody
 * here has to know which one was chosen (../mapEngine). maplibre spreads its own
 * defaults before the supplied object (verified in maplibre-gl.mjs), so
 * `antialias` and `powerPreference` are preserved rather than clobbered.
 *
 * That the printed map is really read back from MapLibre is measured in a real
 * window by desktop/e2e/mapEngine.spec.ts.
 *
 * Lives in its own module for two reasons: the two call sites (the <Map>
 * component and mapCapture's off-screen map) must not drift apart, and a
 * plain exported object is testable — asserting on maplibre's own .d.ts
 * proves nothing about what WE pass.
 */
export const PRESERVE_DRAWING_BUFFER_OPTIONS = {
  /** What mapbox-gl reads. */
  preserveDrawingBuffer: true,
  /** What maplibre-gl v6 reads; mapbox-gl ignores it. */
  canvasContextAttributes: { preserveDrawingBuffer: true },
} as const
