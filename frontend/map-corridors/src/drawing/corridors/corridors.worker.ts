// The corridors of the drawing on a thread of their own: those of a long course take a slow
// computer half a second, and the page would stand still with every step of a dragged point.

import type { Wanted } from './corridorMaker'
import { corridorPreview } from './corridorPreview'

self.addEventListener('message', ({ data }: MessageEvent<Wanted>) => self.postMessage(corridorPreview(data.drawing, data.config)))
