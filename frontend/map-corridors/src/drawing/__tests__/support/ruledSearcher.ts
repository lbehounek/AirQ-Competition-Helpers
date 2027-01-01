// The search as the rule of 2027-01-01 wants it: a way begins and ends only on a line.
//
// The screen has to work with it, while the search package learns it by itself in another
// change. So these tests do not wait for that: here the ways that begin off a line are left
// out of its answers. Once the package does it, this changes nothing and can go.

import type { ReadCourseData } from '@airq/shared-route-network'
import { createLegSearcher, type LegNear, type LegSearcher } from '../../legSearcher'
import { endsOff } from '../../ontoLine'

/** Stands in for `searcherFor` of remoteSearcher.ts. */
export function ruledSearcher(read: ReadCourseData): LegSearcher {
  const searcher = createLegSearcher(read)
  const allows = (near: LegNear | undefined, along: Parameters<typeof endsOff>[1]) => near !== undefined && !endsOff(near, along).length
  return {
    ...searcher,
    offers: async (leg, signal) => {
      const found = await searcher.offers(leg, signal)
      return { ...found, options: found.options.filter(({ along }) => along === 'straight' || allows(found.near, along)) }
    },
    way: async (along, leg, signal) => {
      const found = await searcher.way(along, leg, signal)
      return allows(found.near, along) ? found : { ...found, way: null }
    },
  }
}
