import React, { useRef, useEffect, useState, useCallback, useMemo } from 'react';
import { Box, Tooltip } from '@mui/material';
import type { Photo } from '../types';
import {
  applyWebGLEffects,
  type WebGLContext,
  type ImageAdjustments
} from '../utils/webglUtils';
import { getWebGLContextManager } from '../utils/webglContextManager';
import { drawLabel, getCanvasContext } from '../utils/canvasUtils';
import { useAspectRatio } from '../contexts/AspectRatioContext';
import { useI18n } from '../contexts/I18nContext';
import { useCachedImage } from '../utils/imageCache';
import { intelligentResize } from '../utils/highQualityResize';
import { debugLog } from '../utils/debugLog';
import {
  canvasSizeFor,
  fitPhoto,
  resolveGridBackingWidth,
  resolveLargeBackingWidth,
  GRID_PLACEHOLDER_WIDTH,
  LARGE_CANVAS_WIDTH,
} from '../utils/canvasSizing';
import { useElementWidth } from '../hooks/useElementWidth';
import { useDevicePixelRatio } from '../hooks/useDevicePixelRatio';
import { useIsUserIdle } from '../hooks/useUserActivity';
import type { ApiPhoto } from '../types/api';

interface PhotoEditorApiProps {
  photo: ApiPhoto;
  label: string;
  onUpdate: (canvasState: Photo['canvasState']) => void;
  // NB: no `onRemove`. Deleting a photo is a grid/tray action (PhotoGridApi's
  // slot delete button, the candidate-tray toolbar) — the editor itself has no
  // delete control, so the prop that used to be threaded here was never called.
  size?: 'grid' | 'large';
  // `'candidates'` is accepted but never reaches PDF generation —
  // `buildPdfSets` only reads `session.sets.{set1,set2}`. The attribute is
  // emitted so devtools can tell tray vs slot canvases apart.
  setKey?: 'set1' | 'set2' | 'candidates'; // For PDF generation canvas identification
  showOriginal?: boolean; // Whether to show original (no effects) or edited version
  circleMode?: boolean; // Whether circle mode is enabled
  // Discipline of the set this photo belongs to — sizes the burned-in label per
  // the user's per-mode preference (track −20%, turning −35%). Optional; absent
  // (e.g. candidate-tray thumbs, which pass label="") keeps the default size.
  mode?: 'track' | 'turningpoint';
  /** Only for 'large': free space in CSS px that the photo has to fit into; null = not measured yet. */
  area?: { width: number; height: number } | null;
}

// UNIFIED RENDERING SYSTEM - Same logic for grid and modal
export const BASE_WIDTH = 300;

export const cropImageToAspectRatio = (
  image: HTMLImageElement,
  targetAspect: number,
  canvasSize: { width: number; height: number },
  normalizedOffset?: { x: number; y: number } // -1..1 per axis
): HTMLCanvasElement => {
  const canvas = document.createElement('canvas');
  const ctx = getCanvasContext(canvas);
  if (!ctx) {
    console.warn('Cannot crop image: invalid canvas context');
    return canvas; // Return empty canvas as fallback
  }
  
  const imageAspect = image.width / image.height;
  
  // Calculate what part of the source image to crop to achieve target aspect ratio
  let sourceWidth = image.width;
  let sourceHeight = image.height;
  let sourceX = 0;
  let sourceY = 0;
  
  if (imageAspect > targetAspect) {
    // Image is wider than target - crop width (keep full height)
    sourceWidth = Math.round(image.height * targetAspect);
    const centerX = (image.width - sourceWidth) / 2;
    if (normalizedOffset && typeof normalizedOffset.x === 'number') {
      const halfRangeSource = (image.width - sourceWidth) / 2;
      const clampedNorm = Math.max(-1, Math.min(1, normalizedOffset.x));
      const deltaSource = clampedNorm * halfRangeSource;
      sourceX = Math.round(centerX + deltaSource);
    } else {
      sourceX = Math.round(centerX);
    }
  } else if (imageAspect < targetAspect) {
    // Image is taller than target - crop height (keep full width)  
    sourceHeight = Math.round(image.width / targetAspect);
    const centerY = (image.height - sourceHeight) / 2;
    if (normalizedOffset && typeof normalizedOffset.y === 'number') {
      const halfRangeSource = (image.height - sourceHeight) / 2;
      const clampedNorm = Math.max(-1, Math.min(1, normalizedOffset.y));
      const deltaSource = clampedNorm * halfRangeSource;
      sourceY = Math.round(centerY + deltaSource);
    } else {
      sourceY = Math.round(centerY);
    }
  }
  // Clamp source coordinates to remain within image bounds
  sourceX = Math.max(0, Math.min(image.width - sourceWidth, sourceX));
  sourceY = Math.max(0, Math.min(image.height - sourceHeight, sourceY));
  
  // Set canvas to the exact dimensions expected by calling code
  canvas.width = canvasSize.width;
  canvas.height = canvasSize.height;
  
  // Draw the cropped portion of the source image to fill the canvas
  // The cropped source portion already has the correct aspect ratio
  ctx.drawImage(
    image,
    sourceX, sourceY, sourceWidth, sourceHeight,
    0, 0, canvas.width, canvas.height
  );
  
  return canvas;
};

export const renderPhotoOnCanvas = async (
  canvas: HTMLCanvasElement,
  image: HTMLImageElement,
  canvasState: Photo['canvasState'],
  label: string,
  localPosition?: { x: number; y: number },
  localLabelPosition?: Photo['canvasState']['labelPosition'],
  isDragging = false,
  webglContext?: WebGLContext | null,
  webglManager?: { requestContext: () => WebGLContext | null; releaseContext: (ctx: WebGLContext) => void; isAvailable: boolean },
  // Positional parameter kept (callers pass it) but unused: the render is
  // driven entirely by BASE_WIDTH + `baseHeight`, which already encode the
  // target aspect. Underscore-prefixed so it stays in the signature without
  // tripping noUnusedParameters.
  _aspectRatio = 4/3,
  baseHeight = 225,
  showOriginal = false,
  useHighQuality = false,
  // Discipline of the photo being rendered — drives the per-mode label font
  // size in drawLabel (track −20%, turning −35%; feedback 2026-06-19). Optional
  // so callers that don't care (or pre-date it) keep the default size.
  mode?: 'track' | 'turningpoint',
  // Caller-owned canvas to use as the intermediate effect buffer instead of
  // allocating a new one per call — see where it is consumed below. Omit it
  // (pdfGenerator does) to keep the previous allocate-per-call behavior.
  scratchCanvas?: HTMLCanvasElement,
  // Bypass the resize cache for this render. Set by the PDF export, whose
  // 1600 px targets would otherwise evict the large-modal entries the cache
  // exists to serve. Threaded per-call on purpose: the export yields between
  // photos, so an editor redraw can happen while it runs and MUST keep caching.
  skipResizeCache = false
) => {
  const ctx = getCanvasContext(canvas);
  if (!ctx) {
    console.warn('Cannot render photo on invalid canvas');
    return;
  }
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  
  // Use provided basePosition (dragging position takes priority)
  const basePosition = isDragging && localPosition ? localPosition : canvasState.position;
  
  // For viewport-style aspect ratio, we work with the original image dimensions
  // and use canvas clipping to show only the desired aspect ratio portion
  
  // Calculate scale to fit original image to base dimensions
  const baseScaleX = BASE_WIDTH / image.width;
  const baseScaleY = baseHeight / image.height;
  const baseMinScale = Math.max(baseScaleX, baseScaleY);
  
  // Apply user's scale on top of the base scale
  const actualScale = Math.max(canvasState.scale * baseMinScale, baseMinScale);
  
  // Calculate scaled dimensions of the original image in BASE COORDINATES
  const scaledWidth = image.width * actualScale;
  const scaledHeight = image.height * actualScale;
  
  // Convert from base coordinates to current canvas size
  const scaleRatio = canvas.width / BASE_WIDTH;
  
  // Scale position for display
  let x = basePosition.x * scaleRatio;
  let y = basePosition.y * scaleRatio;
  
  // Scale dimensions for display
  const displayWidth = scaledWidth * scaleRatio;
  const displayHeight = scaledHeight * scaleRatio;
  
  // Apply constraints using original image dimensions (allowing viewport panning)
  if (displayWidth > canvas.width) {
    const maxX = displayWidth - canvas.width;
    x = Math.max(-maxX, Math.min(0, x));
  } else {
    // Center when image is smaller than canvas
    x = (canvas.width - displayWidth) / 2;
  }
  
  if (displayHeight > canvas.height) {
    const maxY = displayHeight - canvas.height;
    y = Math.max(-maxY, Math.min(0, y));
  } else {
    // Center when image is smaller than canvas
    y = (canvas.height - displayHeight) / 2;
  }
  
  // Intermediate buffer for the effect passes. Reused across draws when the
  // caller supplies one: a fresh canvas here meant a ≥1 MB backing store
  // allocated (and GC'd) on every slider tick, per mounted editor. Nothing
  // retains it after this call — WebGL uploads it synchronously and
  // highQualityResize clones before caching — so reuse is safe.
  const tempCanvas = scratchCanvas ?? document.createElement('canvas');
  const tempWidth = Math.ceil(displayWidth);
  const tempHeight = Math.ceil(displayHeight);
  const tempCtx = getCanvasContext(tempCanvas);
  if (!tempCtx) {
    // Fallback: just draw without effects using original image
    ctx.drawImage(image, x, y, displayWidth, displayHeight);
    return;
  }

  /**
   * Size the shared scratch buffer for THIS render and blank it. Returns
   * nothing; assigning either dimension already clears the bitmap, so only the
   * same-size case needs the explicit `clearRect`.
   *
   * WHY it is a function called immediately before each paint rather than a
   * one-off above: the HQ path awaits `intelligentResize`, and two renders can
   * be in flight at once (the `seq` guard in `renderCanvas` exists for exactly
   * that). Preparing the buffer before the await gave the sequence
   * "A clears, A awaits, B clears, B awaits, A paints, B paints" — B's
   * `drawImage` then composited source-over onto A's already effect-processed
   * pixels. Opaque JPEGs hide it because the draw covers the buffer, but
   * the import also accepts PNG, and in a PNG's transparent regions the
   * brightness/contrast pass would be applied twice.
   */
  const resetScratch = () => {
    if (tempCanvas.width !== tempWidth || tempCanvas.height !== tempHeight) {
      tempCanvas.width = tempWidth;
      tempCanvas.height = tempHeight;
    } else {
      tempCtx.clearRect(0, 0, tempWidth, tempHeight);
    }
  };

  // Draw the original image to temp canvas using high-quality resizing when appropriate
  if (useHighQuality && !isDragging && !showOriginal) {
    try {
      debugLog(`🎨 Using high-quality resize for ${image.width}x${image.height} → ${Math.ceil(displayWidth)}x${Math.ceil(displayHeight)}`);

      // Use intelligent high-quality resizing
      const highQualityCanvas = await intelligentResize(
        image,
        Math.ceil(displayWidth),
        Math.ceil(displayHeight),
        {
          unsharpAmount: 80,      // Post-sharpening
          unsharpRadius: 0.6,
          unsharpThreshold: 2,
          skipCache: skipResizeCache
        }
      );

      // Copy high-quality result to temp canvas
      resetScratch();
      tempCtx.drawImage(highQualityCanvas, 0, 0);
    } catch (error) {
      console.warn('High-quality resize failed, falling back to standard rendering:', error);
      // Fallback to standard rendering
      resetScratch();
      tempCtx.drawImage(image, 0, 0, displayWidth, displayHeight);
    }
  } else {
    // Standard fast rendering for dragging or when high-quality is disabled
    resetScratch();
    tempCtx.drawImage(image, 0, 0, displayWidth, displayHeight);
  }
  
  // Skip processing if showing original
  const sharpness = canvasState.sharpness || 0;
  const whiteBalance = canvasState.whiteBalance || { temperature: 0, tint: 0, auto: false };
  
  const needsProcessing = !showOriginal && (
    canvasState.brightness !== 0 || 
    canvasState.contrast !== 1 || 
    sharpness > 0 || 
    whiteBalance.auto || 
    whiteBalance.temperature !== 0 || 
    whiteBalance.tint !== 0
  );

  // Request WebGL context on-demand only when processing is needed
  let webglContextToUse = webglContext;
  let shouldReleaseContext = false;
  
  if (needsProcessing && !webglContextToUse && webglManager && webglManager.isAvailable) {
    webglContextToUse = webglManager.requestContext();
    shouldReleaseContext = true; // Mark for release after processing
  }

  if (needsProcessing && webglContextToUse) {
    // Use WebGL acceleration
    try {
      const adjustments: ImageAdjustments = {
        brightness: canvasState.brightness,
        contrast: canvasState.contrast,
        sharpness: sharpness,
        temperature: whiteBalance.temperature,
        tint: whiteBalance.tint
      };
      
      const processedCanvas = applyWebGLEffects(tempCanvas, adjustments, webglContextToUse);
      
      // Release context if it was requested on-demand
      if (shouldReleaseContext && webglManager) {
        webglManager.releaseContext(webglContextToUse);
      }
      
      if (processedCanvas) {
        // Success! Use the WebGL-processed result
        ctx.drawImage(processedCanvas, x, y);
        // Draw label on main canvas
        const labelPos = isDragging && localLabelPosition ? localLabelPosition : canvasState.labelPosition;
        drawLabel(canvas, label, labelPos, mode);
        return;
      }
    } catch (error) {
      console.warn('WebGL processing failed, falling back to CPU:', error);
      // Release context if it was requested on-demand (in case of error)
      if (shouldReleaseContext && webglManager) {
        webglManager.releaseContext(webglContextToUse);
      }
    }
  }

  // CPU fallback processing
  if (!needsProcessing) {
    // No processing needed, just draw
    ctx.drawImage(tempCanvas, x, y);
  } else {
    // Apply CPU-based image processing
    try {
      const imageData = tempCtx.getImageData(0, 0, tempCanvas.width, tempCanvas.height);
      const data = imageData.data;
    
    // Apply white balance first (if needed)
    if (canvasState.whiteBalance?.auto || 
        canvasState.whiteBalance?.temperature !== 0 || 
        canvasState.whiteBalance?.tint !== 0) {
      
      if (canvasState.whiteBalance?.auto) {
        // Auto white balance: Calculate average color and neutralize
        let rSum = 0, gSum = 0, bSum = 0, count = 0;
        
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] === 0) continue; // Skip transparent
          rSum += data[i];
          gSum += data[i + 1];
          bSum += data[i + 2];
          count++;
        }
        
        if (count > 0) {
          const rAvg = rSum / count;
          const gAvg = gSum / count;
          const bAvg = bSum / count;
          const gray = (rAvg + gAvg + bAvg) / 3;
          
          const rScale = gray / rAvg;
          const gScale = gray / gAvg;
          const bScale = gray / bAvg;
          
          for (let i = 0; i < data.length; i += 4) {
            if (data[i + 3] === 0) continue;
            data[i] = Math.min(255, data[i] * rScale);
            data[i + 1] = Math.min(255, data[i + 1] * gScale);
            data[i + 2] = Math.min(255, data[i + 2] * bScale);
          }
        }
      } else {
        // Manual white balance adjustments
        const temp = canvasState.whiteBalance?.temperature || 0;
        const tint = canvasState.whiteBalance?.tint || 0;
        
        // Temperature: negative = blue, positive = yellow
        const rTemp = temp > 0 ? temp * 1.5 : 0;
        const bTemp = temp < 0 ? -temp * 1.5 : 0;
        
        // Tint: negative = green, positive = magenta
        const gTint = tint < 0 ? -tint : 0;
        const mTint = tint > 0 ? tint * 0.5 : 0;
        
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] === 0) continue;
          
          // Apply temperature
          data[i] = Math.max(0, Math.min(255, data[i] + rTemp - bTemp));     // Red
          data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + bTemp - rTemp)); // Blue
          
          // Apply tint
          data[i] = Math.max(0, Math.min(255, data[i] + mTint));     // Red (magenta)
          data[i + 1] = Math.max(0, Math.min(255, data[i + 1] - gTint)); // Green (fixed: removed +gTint that canceled out -gTint)
          data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + mTint)); // Blue (magenta)
        }
      }
    }
    
    // Apply brightness and contrast
    if (canvasState.brightness !== 0 || canvasState.contrast !== 1) {
      const brightnessAdjust = canvasState.brightness * 2.55;
      const contrastFactor = canvasState.contrast;
      
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 0) continue;
        
        // Apply contrast first, then brightness
        data[i] = (data[i] - 128) * contrastFactor + 128 + brightnessAdjust;
        data[i + 1] = (data[i + 1] - 128) * contrastFactor + 128 + brightnessAdjust;
        data[i + 2] = (data[i + 2] - 128) * contrastFactor + 128 + brightnessAdjust;
        
        // Clamp values
        data[i] = Math.max(0, Math.min(255, data[i]));
        data[i + 1] = Math.max(0, Math.min(255, data[i + 1]));
        data[i + 2] = Math.max(0, Math.min(255, data[i + 2]));
      }
    }
    
    // Apply sharpness using convolution kernel
    if (canvasState.sharpness && canvasState.sharpness > 0) {
      // Create a copy of the data for convolution
      const originalData = new Uint8ClampedArray(data);
      const width = tempCanvas.width;
      const height = tempCanvas.height;
      
      // Sharpness kernel (adjustable strength)
      const strength = canvasState.sharpness / 100; // 0 to 1
      const kernel = [
        0, -strength, 0,
        -strength, 1 + 4 * strength, -strength,
        0, -strength, 0
      ];
      
      // Apply convolution (skip edges for simplicity)
      for (let y = 1; y < height - 1; y++) {
        for (let x = 1; x < width - 1; x++) {
          const idx = (y * width + x) * 4;
          
          if (originalData[idx + 3] === 0) continue; // Skip transparent
          
          for (let c = 0; c < 3; c++) { // RGB channels
            let sum = 0;
            
            // Apply kernel
            for (let ky = -1; ky <= 1; ky++) {
              for (let kx = -1; kx <= 1; kx++) {
                const kidx = ((y + ky) * width + (x + kx)) * 4;
                const kval = kernel[(ky + 1) * 3 + (kx + 1)];
                sum += originalData[kidx + c] * kval;
              }
            }
            
            data[idx + c] = Math.max(0, Math.min(255, sum));
          }
        }
      }
    }
    
    tempCtx.putImageData(imageData, 0, 0);
  } catch (error) {
    console.error('Error applying image adjustments:', error);
    // If we can't apply effects (CORS etc), just use the original image
  }
  
    // Draw the processed image from temp canvas to main canvas
    ctx.drawImage(tempCanvas, x, y);
  }
  
  // Draw label only when not dragging to save work while moving
  if (!isDragging) {
    const labelPos = isDragging && localLabelPosition ? localLabelPosition : canvasState.labelPosition;
    drawLabel(canvas, label, labelPos, mode);
  }
};

// Draw circle overlay on canvas
export const drawCircle = (canvas: HTMLCanvasElement, circle: { x: number; y: number; radius: number; color: string }, scaleRatio: number) => {
  const ctx = getCanvasContext(canvas);
  if (!ctx || !circle) return;
  
  // Convert from base coordinates to canvas coordinates
  const canvasX = circle.x * scaleRatio;
  const canvasY = circle.y * scaleRatio;
  const canvasRadius = circle.radius * scaleRatio;
  
  ctx.save();
  
  // Set circle style based on color
  ctx.strokeStyle = circle.color;
  // Scale line width based on canvas size for consistent visual proportion
  // Base: 1px for 300px canvas, 2px for 600px canvas
  ctx.lineWidth = Math.max(1, Math.round(canvas.width / 300));
  ctx.fillStyle = 'transparent';
  
  // No shadow effects - clean circle appearance
  
  // Draw the circle
  ctx.beginPath();
  ctx.arc(canvasX, canvasY, canvasRadius, 0, 2 * Math.PI);
  ctx.stroke();
  
  ctx.restore();
};

// Draw semi-transparent circle preview
const drawCirclePreview = (canvas: HTMLCanvasElement, circle: { x: number; y: number; radius: number; color: string; opacity?: number }, scaleRatio: number) => {
  const ctx = getCanvasContext(canvas);
  if (!ctx || !circle) return;
  
  // Convert from base coordinates to canvas coordinates
  const canvasX = circle.x * scaleRatio;
  const canvasY = circle.y * scaleRatio;
  const canvasRadius = circle.radius * scaleRatio;
  
  ctx.save();
  
  // Set circle style - solid red with full opacity
  ctx.globalAlpha = circle.opacity || 1.0;
  ctx.strokeStyle = circle.color;
  // Scale line width based on canvas size for consistent visual proportion
  ctx.lineWidth = Math.max(1, Math.round(canvas.width / 300));
  ctx.fillStyle = 'transparent';
  
  // No shadow effects - clean circle preview appearance
  
  // Draw the circle (solid, no dashing)
  ctx.beginPath();
  ctx.arc(canvasX, canvasY, canvasRadius, 0, 2 * Math.PI);
  ctx.stroke();
  
  ctx.restore();
};

const PhotoEditorApiImpl: React.FC<PhotoEditorApiProps> = ({
  photo,
  label,
  onUpdate,
  size = 'grid',
  setKey,
  showOriginal = false,
  circleMode: externalCircleMode = false,
  mode,
  area
}) => {
  const { currentRatio } = useAspectRatio();
  // Everything in this component keys off the numeric ratio, never the option
  // object — a primitive keeps the memo/dependency lists below stable.
  const ratio = currentRatio.ratio;
  
  // All hooks must be called before any conditional logic or early returns
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { t } = useI18n();
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [circleMode, setCircleMode] = useState(externalCircleMode);
  const [isDraggingCircle, setIsDraggingCircle] = useState(false);
  const [circlePreview, setCirclePreview] = useState<{ x: number; y: number } | null>(null);
  const [circleStartPos, setCircleStartPos] = useState<{ x: number; y: number } | null>(null);  // Track initial circle position for click vs drag
  const [localCirclePosition, setLocalCirclePosition] = useState<{ x: number; y: number } | null>(null);  // Local circle position for smooth dragging
  // `number`, not `ReturnType<typeof setTimeout>`: @types/node is in this
  // program (vite.config.ts) and its global `setTimeout` overload returns
  // `NodeJS.Timeout`, so the inferred alias disagreed with what the DOM
  // `window.setTimeout` below actually returns. Every timer in this file goes
  // through `window.*` for the same reason.
  const pendingUpdateRef = useRef<number | null>(null);
  const tempCanvasRef = useRef<HTMLCanvasElement | null>(null);
  // Reusable effect buffer handed to renderPhotoOnCanvas so it stops
  // allocating a ~1 MB canvas per draw.
  const scratchCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [dragScaleFactor, setDragScaleFactor] = useState(1);
  // Idle detection now lives in ONE module-level store shared by every editor
  // instead of a listener pair + timer per editor, and only the modal editor
  // subscribes: `useHighQuality` below is gated on `size === 'large'`, so a
  // grid editor that re-rendered on every idle flip was redrawing its canvas
  // for a value it could never use.
  const isIdle = useIsUserIdle(size === 'large');

  // Use cached image loading - provide safe defaults for when photo is null
  const { image: loadedImage, error: imageError } = useCachedImage(
    photo?.id || '',
    photo?.sessionId || '',
    photo?.url || ''
  );
  
  // Local state for smooth dragging - provide safe defaults
  const [localPosition, setLocalPosition] = useState(photo?.canvasState?.position || { x: 0, y: 0 });
  const [localLabelPosition, setLocalLabelPosition] = useState(photo?.canvasState?.labelPosition || { x: 0, y: 0 });
  
  // WebGL context management
  // Capability detection lives entirely inside `useWebGLContext` /
  // `applyWebGLEffects` (they fall back to the 2D path on their own), so this
  // component keeps no `webglSupported` flag of its own — nothing here ever
  // branched on it.
  // One stable handle per editor instance. `isAvailable` is a GETTER so
  // `renderPhotoOnCanvas` reads the live pool state at draw time — a
  // render-time boolean went stale as other editors borrowed contexts — and,
  // more importantly, `useWebGLContext()` returned a fresh object literal on
  // every render, which was one of the two things that changed `renderCanvas`'s
  // identity (and therefore redrew the canvas) on EVERY React render.
  const webglManager = useMemo(() => {
    const manager = getWebGLContextManager();
    return {
      requestContext: () => manager.requestContext(),
      releaseContext: (context: WebGLContext) => manager.releaseContext(context),
      get isAvailable() { return manager.getAvailableContextCount() > 0; },
    };
  }, []);
  const [lowPerformanceMode, setLowPerformanceMode] = useState<boolean>(false);

  // --- Canvas backing-store sizing -----------------------------------------
  // The policy itself (and the reason it exists) lives in utils/canvasSizing.
  // In short: a grid canvas is CSS-sized to its cell, so its backing store now
  // tracks the cell (measured CSS px × DPR, rounded up to a 100 px quantum,
  // clamped to 300–600) instead of being a flat 600 for everything down to a
  // 144 px tray thumb. The photo of the dialog fills the `area` it is given; its
  // backing width differs from its CSS width, so everything that converts a
  // pointer position divides by `rect.width`, never by `canvas.width`.
  //
  // A callback ref (not a `useRef`) because the wrapper Box is the LAST of four
  // render branches and only exists after the image has loaded asynchronously;
  // a ref read in a mount effect would be null forever.
  const [wrapperEl, setWrapperEl] = useState<HTMLDivElement | null>(null);
  const cssWidth = useElementWidth(wrapperEl, size === 'grid');
  const dpr = useDevicePixelRatio();
  const areaWidth = area?.width;
  const areaHeight = area?.height;
  /** CSS size of the photo in the dialog. */
  const largeCanvasSize = useMemo(
    () => (areaWidth && areaHeight
      ? fitPhoto({ width: areaWidth, height: areaHeight }, ratio)
      : canvasSizeFor(LARGE_CANVAS_WIDTH, ratio)),
    [areaWidth, areaHeight, ratio],
  );
  const backingWidth = size === 'large'
    ? resolveLargeBackingWidth(largeCanvasSize.width, dpr)
    : resolveGridBackingWidth(cssWidth, dpr);
  const canvasSize = useMemo(() => canvasSizeFor(backingWidth, ratio), [backingWidth, ratio]);
  const gridPlaceholderSize = useMemo(() => canvasSizeFor(GRID_PLACEHOLDER_WIDTH, ratio), [ratio]);
  // Grid draws wait for the measured cell width; without this gate the first
  // draw lands at the 300 px fallback and is immediately followed by a second
  // draw at the measured width — double work on every remount. Environments
  // with no ResizeObserver (jsdom) never get a measurement, so they draw
  // immediately at the minimum.
  const isMeasured = size !== 'grid' || cssWidth !== null || typeof ResizeObserver === 'undefined';

  // Sync local states when photo changes
  useEffect(() => {
    if (!photo?.canvasState) return;
    
    if (!isDragging) {
      setLocalPosition(photo.canvasState.position);
    }
    setLocalLabelPosition(photo.canvasState.labelPosition);
  }, [photo?.canvasState?.position, photo?.canvasState?.labelPosition, isDragging]);

  // Sync with external circle mode
  useEffect(() => {
    setCircleMode(externalCircleMode);
    // Clear preview when mode changes
    if (!externalCircleMode) {
      setCirclePreview(null);
    }
  }, [externalCircleMode]);

  // Update local position when scale changes
  useEffect(() => {
    if (!photo?.canvasState || isDragging) return;
    
    setLocalPosition(photo.canvasState.position);
  }, [photo?.canvasState?.scale, isDragging]);

  // Handle auto white balance calculation
  useEffect(() => {
    if (!photo?.canvasState?.whiteBalance?.auto || !loadedImage || !canvasRef.current) return;

    // Create a temporary canvas to analyze the image
    const tempCanvas = document.createElement('canvas');
    const baseHeight = BASE_WIDTH / ratio;
    const croppedImage = cropImageToAspectRatio(loadedImage, ratio, { width: BASE_WIDTH, height: baseHeight });
    tempCanvas.width = croppedImage.width;
    tempCanvas.height = croppedImage.height;
    const tempCtx = getCanvasContext(tempCanvas);
    
    if (!tempCtx) return;
    
    tempCtx.drawImage(croppedImage, 0, 0);
    
    try {
      const imageData = tempCtx.getImageData(0, 0, tempCanvas.width, tempCanvas.height);
      const data = imageData.data;
      
      // Calculate average color values
      let rSum = 0, gSum = 0, bSum = 0, count = 0;
      
      // Sample every 10th pixel for performance
      for (let i = 0; i < data.length; i += 40) { // Skip 10 pixels (4 bytes per pixel)
        if (data[i + 3] === 0) continue; // Skip transparent
        rSum += data[i];
        gSum += data[i + 1];
        bSum += data[i + 2];
        count++;
      }
      
      if (count > 0) {
        const rAvg = rSum / count;
        const gAvg = gSum / count;
        const bAvg = bSum / count;
        const gray = (rAvg + gAvg + bAvg) / 3;
        
        // Calculate color temperature correction
        // Red/Blue imbalance indicates temperature
        const rbRatio = rAvg / bAvg;
        let temperature = 0;
        if (rbRatio > 1) {
          // Image is too warm (red), need cooling (negative temperature)
          temperature = -Math.min(100, (rbRatio - 1) * 50);
        } else if (rbRatio < 1) {
          // Image is too cool (blue), need warming (positive temperature)
          temperature = Math.min(100, (1 - rbRatio) * 50);
        }
        
        // Calculate tint correction
        // Green imbalance indicates tint
        const greenBalance = gAvg / gray;
        let tint = 0;
        if (greenBalance > 1) {
          // Too much green, need magenta (positive tint)
          tint = Math.min(100, (greenBalance - 1) * 50);
        } else if (greenBalance < 1) {
          // Too little green, need more green (negative tint)
          tint = -Math.min(100, (1 - greenBalance) * 50);
        }
        
        // Update with calculated values and turn off auto
        onUpdate({
          ...photo.canvasState,
          whiteBalance: {
            temperature: Math.round(temperature),
            tint: Math.round(tint),
            auto: false // Turn off auto so user can further adjust
          }
        });
      }
    } catch (error) {
      console.error('Error calculating auto white balance:', error);
      // Reset auto flag on error
      onUpdate({
        ...photo.canvasState,
        whiteBalance: {
          ...photo.canvasState.whiteBalance,
          auto: false
        }
      });
    }
  }, [photo?.canvasState?.whiteBalance?.auto, loadedImage, onUpdate]);

  // Enable high-quality (pica) rendering only for the modal, only while the
  // user is not interacting. Hoisted above `renderCanvas` so it can be a
  // dependency in its own right: an idle flip that lands while dragging or
  // while showing the original no longer changes this value, so it no longer
  // triggers a redraw that could not have looked different.
  const useHighQuality = !isDragging && !showOriginal && size === 'large' && isIdle;

  // Monotonic render id. `renderPhotoOnCanvas` awaits pica, so two renders can
  // be in flight at once and the slower (older) one must not blit over the
  // newer result — see the guard after the await.
  const renderSeqRef = useRef(0);

  // Render canvas
  const renderCanvas = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas || !loadedImage || !photo?.canvasState || !isMeasured) return;

    const seq = ++renderSeqRef.current;

    // Create or reuse a temporary canvas for atomic rendering to prevent distortion flash
    let tempCanvas = tempCanvasRef.current;
    const targetWidth = Math.round(canvasSize.width * (isDragging ? dragScaleFactor : 1));
    const targetHeight = Math.round(canvasSize.height * (isDragging ? dragScaleFactor : 1));
    if (!tempCanvas) {
      tempCanvas = document.createElement('canvas');
      tempCanvasRef.current = tempCanvas;
    }
    if (tempCanvas.width !== targetWidth || tempCanvas.height !== targetHeight) {
      tempCanvas.width = targetWidth;
      tempCanvas.height = targetHeight;
    }

    // Render to temporary canvas first
    await renderPhotoOnCanvas(
      tempCanvas,
      loadedImage,
      photo.canvasState,
      label,
      localPosition,
      localLabelPosition,
      isDragging,
      null, // WebGL context will be requested on-demand in renderCanvas
      webglManager,
      ratio,
      BASE_WIDTH / ratio,
      (showOriginal || isDragging),
      useHighQuality,
      mode,
      (scratchCanvasRef.current ??= document.createElement('canvas'))
    );

    // A newer render superseded this one while pica was working — blitting it
    // now would paint a stale frame over the fresh one.
    if (seq !== renderSeqRef.current) return;

    // Draw circle overlay if it exists
    if (photo.canvasState.circle && photo.canvasState.circle.visible) {
      // Of the canvas drawn on: while the photo is dragged it has half the size.
      const scaleRatio = tempCanvas.width / BASE_WIDTH;
      // Use local position during dragging for smooth feedback
      const circleToRender = isDraggingCircle && localCirclePosition 
        ? { ...photo.canvasState.circle, x: localCirclePosition.x, y: localCirclePosition.y }
        : photo.canvasState.circle;
      drawCircle(tempCanvas, circleToRender, scaleRatio);
    }
    
    // Draw circle preview if in circle mode without existing circle
    if (circleMode && !photo.canvasState.circle && circlePreview) {
      const scaleRatio = canvasSize.width / BASE_WIDTH;
      const previewCircle = {
        x: circlePreview.x,
        y: circlePreview.y,
        radius: 55, // Default radius
        color: 'red' // Full opacity - exactly like the final circle
      };
      drawCirclePreview(tempCanvas, previewCircle, scaleRatio);
    }

    // Atomically update the visible canvas - no distortion flash
    canvas.width = canvasSize.width;
    canvas.height = canvasSize.height;
    const ctx = getCanvasContext(canvas);
    if (ctx) {
      if (isDragging && dragScaleFactor < 1) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'medium';
      }
      ctx.drawImage(tempCanvas, 0, 0, canvasSize.width, canvasSize.height);
    }
    // Dependency notes (this list is the whole point of the WP): the individual
    // `photo?.canvasState?.*` fields are gone because `photo?.canvasState` already
    // subsumes them; `currentRatio` (a fresh-per-render object under the old
    // context) became the primitive `ratio`; `isIdleHQ` became the derived
    // `useHighQuality`; and `isMeasured` is REQUIRED — when the measured width
    // happens to resolve to the same value as the unmeasured fallback,
    // `canvasSize` is memo-identical and nothing else here would re-fire the
    // effect. Everything that remains is per-editor local state, so an edit to
    // one photo no longer redraws the other ~19 mounted canvases.
  }, [loadedImage, photo?.canvasState, label, canvasSize, isMeasured, localPosition, localLabelPosition, isDragging, isDraggingCircle, localCirclePosition, webglManager, ratio, showOriginal, useHighQuality, circleMode, circlePreview, dragScaleFactor, size, mode]);

  useEffect(() => {
    renderCanvas().catch(error => {
      console.error('Render canvas failed:', error);
    });
  }, [renderCanvas]);

  // Detect device capability and enable low-performance mode heuristics
  useEffect(() => {
    try {
      const cores = navigator.hardwareConcurrency || 4;
      // `deviceMemory` is a Chromium-only extension (Device Memory API) and is
      // absent from lib.dom, so it is read through a narrow structural view
      // rather than `any`. Everywhere else it is undefined and the `|| 4`
      // fallback keeps the heuristic on its "assume mid-range" default.
      const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory || 4; // GB
      setLowPerformanceMode(cores <= 4 || mem <= 4);
    } catch {
      setLowPerformanceMode(false);
    }
  }, []);

  // Document-level drag handling for better UX
  useEffect(() => {
    if ((!isDragging && !isDraggingCircle) || !canvasRef.current || !loadedImage) return;

    // Mouse move handler - no throttling for smoother movement
    const handleDocumentMouseMove = (e: MouseEvent) => {
      // No markInteraction() here any more — the shared activity store listens
      // for pointermove/pointerup on the window and covers this (and the wheel
      // and mousedown sites below).
      const canvas = canvasRef.current;
      if (!canvas) return;

      const rect = canvas.getBoundingClientRect();
      const rawX = e.clientX - rect.left;
      const rawY = e.clientY - rect.top;
      
      // Option A: Clamp to canvas bounds for smooth edges
      const x = Math.max(0, Math.min(rect.width, rawX));
      const y = Math.max(0, Math.min(rect.height, rawY));

      const deltaX = x - dragStart.x;
      const deltaY = y - dragStart.y;

      // Handle circle dragging
      if (isDraggingCircle && photo.canvasState.circle) {
        // Bind the narrowed circle to a local: the debounced callback below
        // runs later, where TypeScript can no longer see this guard, and
        // spreading the possibly-null property would drop every field to
        // optional and violate `Photo['canvasState']['circle']`.
        const circle = photo.canvasState.circle;
        const scaleRatio = rect.width / BASE_WIDTH;
        const baseX = x / scaleRatio;
        const baseY = y / scaleRatio;

        // Constrain circle to canvas bounds
        const constrainedX = Math.max(circle.radius, Math.min(BASE_WIDTH - circle.radius, baseX));
        const constrainedY = Math.max(circle.radius, Math.min(BASE_WIDTH / ratio - circle.radius, baseY));
        
        // Update local position immediately for smooth visual feedback
        setLocalCirclePosition({ x: constrainedX, y: constrainedY });
        
        // Debounce the actual state update to reduce re-renders
        if (pendingUpdateRef.current) {
          window.clearTimeout(pendingUpdateRef.current);
        }
        pendingUpdateRef.current = window.setTimeout(() => {
          onUpdate({
            ...photo.canvasState,
            circle: {
              ...circle,
              x: constrainedX,
              y: constrainedY
            }
          });
        }, 16); // Update every ~16ms (60fps)
        
        // Clear the start position since we're actually dragging now
        setCircleStartPos(null);
        setDragStart({ x, y });
        return;
      }

      // Convert deltas back to base coordinates for storage
      const scaleRatio = rect.width / BASE_WIDTH;
      const baseDeltaX = deltaX / scaleRatio;
      const baseDeltaY = deltaY / scaleRatio;
      
      // console.log('🖱️ Mouse drag event:', { deltaX, deltaY, baseDeltaX, baseDeltaY });
      
      // Calculate new position for each axis independently
      const newPosition = {
        x: localPosition.x + baseDeltaX,
        y: localPosition.y + baseDeltaY
      };

      // Apply constraints in base coordinate system using original image dimensions
      const baseHeight = BASE_WIDTH / ratio;
      
      // Calculate scale to fit original image to base dimensions
      const baseScaleX = BASE_WIDTH / loadedImage.width;
      const baseScaleY = baseHeight / loadedImage.height;
      const baseMinScale = Math.max(baseScaleX, baseScaleY);
      
      // Apply user's scale on top of the base scale
      const actualScale = Math.max(photo.canvasState.scale * baseMinScale, baseMinScale);
      const scaledWidth = loadedImage.width * actualScale;
      const scaledHeight = loadedImage.height * actualScale;

      // Track which axes actually moved after constraints
      let actualDeltaX = 0;
      let actualDeltaY = 0;
      
      // Constrain X axis for viewport-style panning
      if (scaledWidth > BASE_WIDTH) {
        const maxX = scaledWidth - BASE_WIDTH;
        const constrainedX = Math.max(-maxX, Math.min(0, newPosition.x));
        actualDeltaX = constrainedX - localPosition.x;
        newPosition.x = constrainedX;
      } else {
        // Center when image is smaller than canvas
        newPosition.x = (BASE_WIDTH - scaledWidth) / 2;
        actualDeltaX = newPosition.x - localPosition.x;
      }
      
      // Constrain Y axis for viewport-style panning
      if (scaledHeight > baseHeight) {
        const maxY = scaledHeight - baseHeight;
        const constrainedY = Math.max(-maxY, Math.min(0, newPosition.y));
        actualDeltaY = constrainedY - localPosition.y;
        newPosition.y = constrainedY;
      } else {
        // Center when image is smaller than canvas
        newPosition.y = (baseHeight - scaledHeight) / 2;
        actualDeltaY = newPosition.y - localPosition.y;
      }

      setLocalPosition(newPosition);
      
      // Only update dragStart for axes that actually moved
      const newDragStart = {
        x: actualDeltaX !== 0 ? x : dragStart.x,
        y: actualDeltaY !== 0 ? y : dragStart.y
      };
      setDragStart(newDragStart);
      
      // Update position with debouncing for smooth dragging
      if (pendingUpdateRef.current) {
        window.clearTimeout(pendingUpdateRef.current);
      }
      
      const debounceMs = lowPerformanceMode ? 60 : 30;
      pendingUpdateRef.current = window.setTimeout(() => {
        onUpdate({ ...photo.canvasState, position: newPosition });
      }, debounceMs);
    };

    const handleDocumentMouseUp = () => {
      // Handle circle placement
      if (isDraggingCircle) {
        if (circleStartPos && photo.canvasState.circle) {
          // If circleStartPos is still set, it means we didn't drag - instant placement
          const constrainedX = Math.max(photo.canvasState.circle.radius, Math.min(BASE_WIDTH - photo.canvasState.circle.radius, circleStartPos.x));
          const constrainedY = Math.max(photo.canvasState.circle.radius, Math.min(BASE_WIDTH / ratio - photo.canvasState.circle.radius, circleStartPos.y));
          
          onUpdate({
            ...photo.canvasState,
            circle: {
              ...photo.canvasState.circle,
              x: constrainedX,
              y: constrainedY
            }
          });
        } else if (localCirclePosition && photo.canvasState.circle) {
          // We were dragging - apply final position
          if (pendingUpdateRef.current) {
            window.clearTimeout(pendingUpdateRef.current);
          }
          onUpdate({
            ...photo.canvasState,
            circle: {
              ...photo.canvasState.circle,
              x: localCirclePosition.x,
              y: localCirclePosition.y
            }
          });
        }
      }
      
      // Handle normal photo drag
      if (isDragging && pendingUpdateRef.current) {
        window.clearTimeout(pendingUpdateRef.current);
        onUpdate({ ...photo.canvasState, position: localPosition });
      }
      
      setIsDragging(false);
      setDragScaleFactor(1);
      setIsDraggingCircle(false);
      setCircleStartPos(null);
      setLocalCirclePosition(null);
      
      // Restore text selection and cursor
      document.body.style.userSelect = '';
      document.body.style.webkitUserSelect = '';
      document.body.style.cursor = '';
    };

    // Prevent text selection and scrolling during drag
    document.body.style.userSelect = 'none';
    document.body.style.webkitUserSelect = 'none';
    document.body.style.cursor = isDraggingCircle ? 'move' : 'grabbing';
    
    document.addEventListener('pointermove', handleDocumentMouseMove);
    document.addEventListener('pointerup', handleDocumentMouseUp);
    document.addEventListener('pointercancel', handleDocumentMouseUp);
    
    // Prevent scrolling during drag
    const preventScroll = (e: Event) => {
      if (isDragging) e.preventDefault();
    };
    document.addEventListener('wheel', preventScroll, { passive: false });
    document.addEventListener('touchmove', preventScroll, { passive: false });

    // Cleanup
    return () => {
      document.removeEventListener('pointermove', handleDocumentMouseMove);
      document.removeEventListener('pointerup', handleDocumentMouseUp);
      document.removeEventListener('pointercancel', handleDocumentMouseUp);
      document.removeEventListener('wheel', preventScroll);
      document.removeEventListener('touchmove', preventScroll);
      
      // Restore body styles
      document.body.style.userSelect = '';
      document.body.style.webkitUserSelect = '';
      document.body.style.cursor = '';
    };
  }, [isDragging, isDraggingCircle, dragStart, localPosition, loadedImage, photo.canvasState, ratio, onUpdate, circleStartPos, localCirclePosition]);

  // NB: no circle hit-test helper. In circle mode a press anywhere on the
  // canvas grabs the existing circle — a short click teleports it to the
  // pointer, a drag moves it (see `handleMouseDown` / `handleDocumentMouseUp`).
  // Requiring the press to land inside the circle would break that.

  // Helper function to convert canvas coordinates to base coordinates
  const canvasToBaseCoords = (canvasX: number, canvasY: number, cssWidth: number) => {
    const scaleRatio = cssWidth / BASE_WIDTH;
    return {
      x: canvasX / scaleRatio,
      y: canvasY / scaleRatio
    };
  };

  // Mouse handlers
  const handleMouseDown = (event: React.MouseEvent<HTMLCanvasElement>) => {
    if (size === 'grid') return; // No dragging in grid view
    if (!loadedImage || !photo?.canvasState) return;
    
    // Ignore if already dragging (prevents double-start race condition)
    if (isDragging) return;

    // Clear any pending updates
    if (pendingUpdateRef.current) {
      window.clearTimeout(pendingUpdateRef.current);
    }

    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;

    // Check if in circle mode
    if (circleMode) {
      const baseCoords = canvasToBaseCoords(x, y, rect.width);
      
      // If no circle exists yet, place it immediately
      if (!photo.canvasState.circle) {
        const newCircle = {
          x: baseCoords.x,
          y: baseCoords.y,
          radius: 55, // Use default radius of 55
          color: 'red' as const,
          visible: true
        };
        onUpdate({
          ...photo.canvasState,
          circle: newCircle
        });
        // Clear preview after placing
        setCirclePreview(null);
      } else {
        // Circle exists - prepare for click or drag
        setIsDraggingCircle(true);
        setDragStart({ x, y });
        setCircleStartPos(baseCoords); // Remember where we clicked for potential instant placement
        setLocalCirclePosition({ x: photo.canvasState.circle.x, y: photo.canvasState.circle.y }); // Initialize local position
      }
      
      event.preventDefault();
      return;
    }

    // Normal photo dragging
    setIsDragging(true);
    setDragScaleFactor(0.5);
    setDragStart({ x, y });
    // Sync local position to current state to avoid stale position
    setLocalPosition(photo.canvasState.position);
    event.preventDefault();
    
    // Prevent browser's default drag-and-drop for images
    event.nativeEvent.stopPropagation();
  };

  // Note: handleMouseMove and handleMouseUp are now handled by document-level events in useEffect above
  // This provides better UX as dragging continues even when mouse leaves the canvas

  // Handle mouse move for circle preview
  const handleCanvasMouseMove = (event: React.MouseEvent<HTMLCanvasElement>) => {
    if (size === 'grid') return; // No preview in grid view
    if (!circleMode || photo.canvasState.circle) return; // Only show preview when in circle mode without existing circle
    
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    
    const baseCoords = canvasToBaseCoords(x, y, rect.width);
    setCirclePreview(baseCoords);
  };
  
  // Clear preview when mouse leaves canvas
  const handleCanvasMouseLeave = () => {
    if (circleMode && !photo.canvasState.circle) {
      setCirclePreview(null);
    }
  };

  const handleWheel = (event: React.WheelEvent<HTMLCanvasElement>) => {
    if (size === 'grid') return; // Only allow zoom in modal view
    if (!loadedImage || !photo?.canvasState) return;

    event.preventDefault(); // Prevent page scrolling

    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const mouseX = event.clientX - rect.left;
    const mouseY = event.clientY - rect.top;

    // Calculate zoom direction and amount
    const zoomFactor = event.deltaY < 0 ? 1.1 : 0.9; // Zoom in/out by 10%
    const currentScale = photo.canvasState.scale;
    const newScale = Math.max(1.0, Math.min(3.0, currentScale * zoomFactor)); // Clamp between 1.0 and 3.0

    if (Math.abs(newScale - currentScale) < 0.01) return; // No significant change

    // Calculate zoom center in base coordinates
    const scaleRatio = rect.width / BASE_WIDTH;
    const baseCenterX = mouseX / scaleRatio;
    const baseCenterY = mouseY / scaleRatio;

    // Calculate position adjustment to keep the point under the mouse cursor fixed
    // When zooming, we want the image point under the cursor to stay in the same place
    const scaleDiff = newScale - currentScale;
    const currentPosition = photo.canvasState.position;
    
    // The point under the mouse in image space (relative to image origin)
    const imagePointX = baseCenterX - currentPosition.x;
    const imagePointY = baseCenterY - currentPosition.y;
    
    // After zoom, this point moves by the scale difference
    // We need to adjust position to compensate
    const newPosition = {
      x: currentPosition.x - imagePointX * scaleDiff,
      y: currentPosition.y - imagePointY * scaleDiff
    };

    // Apply constraints in base coordinates
    // Use base dimensions for cropping to match render logic
    const baseHeight = BASE_WIDTH / ratio;
    const croppedImage = cropImageToAspectRatio(loadedImage, ratio, { width: BASE_WIDTH, height: baseHeight });
    const minScaleX = BASE_WIDTH / croppedImage.width;
    const minScaleY = baseHeight / croppedImage.height;
    const minScale = Math.max(minScaleX, minScaleY);
    const actualScale = Math.max(newScale, minScale);
    const scaledWidth = croppedImage.width * actualScale;
    const scaledHeight = croppedImage.height * actualScale;

    // Constrain position - both axes use base dimensions
    if (scaledWidth > BASE_WIDTH) {
      const maxX = scaledWidth - BASE_WIDTH;
      newPosition.x = Math.max(-maxX, Math.min(0, newPosition.x));
    } else {
      // Center horizontally if image doesn't overflow
      newPosition.x = (BASE_WIDTH - scaledWidth) / 2;
    }
    
    if (scaledHeight > baseHeight) {
      const maxY = scaledHeight - baseHeight;
      newPosition.y = Math.max(-maxY, Math.min(0, newPosition.y));
    } else {
      // Center vertically if image doesn't overflow
      newPosition.y = (baseHeight - scaledHeight) / 2;
    }

    // Update canvas state
    onUpdate({
      ...photo.canvasState,
      scale: newScale,
      position: newPosition
    });
  };

  // Conditional rendering - single return statement handles all states
  return (
    <>
      {!photo || !photo.canvasState ? (
        <Box sx={{
          width: size === 'large' ? largeCanvasSize.width : gridPlaceholderSize.width,
          height: size === 'large' ? largeCanvasSize.height : gridPlaceholderSize.height,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          bgcolor: 'grey.50',
          border: '1px solid',
          borderColor: 'grey.300',
          borderRadius: '8px',
          color: 'grey.600'
        }}>
          {t('photoStatus.none')}
        </Box>
      ) : imageError ? (
        <Box sx={{
          width: size === 'large' ? largeCanvasSize.width : '100%',
          height: size === 'large' ? largeCanvasSize.height : '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          bgcolor: 'error.light',
          color: 'error.contrastText',
          borderRadius: 1
        }}>
          {t('photoStatus.failed')}
        </Box>
      ) : !loadedImage ? (
        <Box sx={{
          width: size === 'large' ? largeCanvasSize.width : '100%',
          height: size === 'large' ? largeCanvasSize.height : '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          bgcolor: 'grey.100',
          color: 'grey.600',
          borderRadius: 1
        }}>
          {t('photoStatus.loading')}
        </Box>
      ) : (
        <Box
          // Callback ref: this Box is what useElementWidth measures, and it only
          // exists in this branch (after the image loaded), so the hook has to
          // be handed the node rather than read a ref.
          ref={setWrapperEl}
          sx={{
            position: 'relative',
            width: size === 'large' ? largeCanvasSize.width : '100%',
            height: size === 'large' ? largeCanvasSize.height : '100%'
          }}
        >
          <canvas
            ref={canvasRef}
            data-photo-id={photo.id}
            data-set-key={setKey}
            data-label={label}
            style={{
              width: '100%',
              height: '100%',
              maxWidth: '100%',
              maxHeight: '100%',
              cursor: size === 'grid' ? 'pointer' : 
                      circleMode ? 'crosshair' : 
                      (isDragging || isDraggingCircle) ? 'grabbing' : 'grab',
              border: '1px solid',
              borderColor: size === 'grid' ? 'transparent' : '#e0e0e0',
              borderRadius: size === 'grid' ? 0 : '4px', // Rectangular for grid (PDF preview), rounded for modal
              display: 'block'
            }}
            onMouseDown={handleMouseDown}
            onMouseMove={handleCanvasMouseMove}
            onMouseLeave={handleCanvasMouseLeave}
            onWheel={handleWheel}
            onDragStart={(e) => e.preventDefault()} // Prevent browser's default image drag
          />

          {size === 'grid' && (
            <Tooltip title={`Photo ${label} - Click to edit`} placement="top">
              <Box sx={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                pointerEvents: 'none'
              }} />
            </Tooltip>
          )}
        </Box>
      )}
    </>
  );
};

/**
 * Memoized public export. Every per-photo prop the grid passes is either a
 * primitive or an object whose identity is preserved for untouched photos
 * (`updatePhotoState` maps only the edited photo), so the default shallow
 * comparison is sufficient — editing photo A no longer re-renders B..N.
 */
export const PhotoEditorApi = React.memo(PhotoEditorApiImpl);
PhotoEditorApi.displayName = 'PhotoEditorApi';
