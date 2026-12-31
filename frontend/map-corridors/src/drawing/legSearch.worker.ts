// The search for ways, on a thread of its own. Everything it does is in searchHost.ts.

import { courseDataFrom } from './courseData'
import { hostSearches, type FromSearch, type ToSearch } from './searchHost'

const take = hostSearches(courseDataFrom, (message: FromSearch) => self.postMessage(message))
self.addEventListener('message', ({ data }: MessageEvent<ToSearch>) => take(data))
