// The other end of the search: what the web worker does with the messages of the page.
// Apart from the worker itself, so that a test can run both ends without one.

import { CourseDataError, type CourseDataFailure, type Followed, type ReadCourseData } from '@airq/shared-route-network'
import { createLegSearcher, type LegEnds, type LegOffers, type LegSearcher, type LegWay } from './legSearcher'

/** A question about a leg. `along` is there when only one way is wanted. */
export interface SearchQuestion { readonly leg: LegEnds; readonly along?: Followed }

/** What the page says. The first message is `open`, with the full address of the map data. */
export type ToSearch =
  | { readonly open: string }
  | { readonly id: number; readonly ask: SearchQuestion }
  | { readonly id: number; readonly cancel: true }

/** Why there is no answer. An error does not keep its class on the way, so the fields travel by themselves. */
export type SearchFault = { readonly failure: CourseDataFailure; readonly path: string } | { readonly message: string }

/** What the worker says. Every question ends in exactly one message with its id, a cancelled one in `ended`. */
export type FromSearch =
  | { readonly ready: true }
  | { readonly id: number; readonly answer: LegOffers | LegWay }
  | { readonly id: number; readonly fault: SearchFault }
  | { readonly id: number; readonly ended: true }

/** An error as it can be sent. */
const faultOf = (error: unknown): SearchFault =>
  error instanceof CourseDataError ? { failure: error.failure, path: error.path } : { message: error instanceof Error ? error.message : String(error) }

/** Answer the messages of a page: gives the function that takes them. `readerFor` reads the data under an address. */
export function hostSearches(readerFor: (base: string) => ReadCourseData, post: (message: FromSearch) => void): (message: ToSearch) => void {
  const running = new Map<number, AbortController>()
  let searcher: LegSearcher | null = null

  async function answer(id: number, { leg, along }: SearchQuestion) {
    const controller = new AbortController()
    running.set(id, controller)
    try {
      if (!searcher) throw new Error('The search was asked before it was opened')
      post({ id, answer: await (along ? searcher.way(along, leg, controller.signal) : searcher.offers(leg, controller.signal)) })
    } catch (error) {
      post(controller.signal.aborted ? { id, ended: true } : { id, fault: faultOf(error) })
    }
    running.delete(id)
  }

  return (message) => {
    if ('open' in message) {
      searcher = createLegSearcher(readerFor(message.open))
      post({ ready: true })
    } else if ('ask' in message) void answer(message.id, message.ask)
    else running.get(message.id)?.abort()
  }
}
