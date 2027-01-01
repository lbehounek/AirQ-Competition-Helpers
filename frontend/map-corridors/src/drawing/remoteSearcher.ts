// The page's end of the search: asks a web worker, so the map and the buttons go on working.

import { CourseDataError } from '@airq/shared-route-network'
import { courseDataAddress, readCourseData } from './courseData'
import { createLegSearcher, unlessAborted, type LegOffers, type LegSearcher, type LegWay } from './legSearcher'
import type { FromSearch, SearchFault, SearchQuestion, ToSearch } from './searchHost'

/** The part of a `Worker` that is used here. */
export type SearchPort = Pick<Worker, 'postMessage' | 'terminate' | 'addEventListener'>

/**
 * A worker takes the news that a search is cancelled only between two of its parts, and one
 * part can last 4 s on a long leg. After this long it is replaced by a new one, which has to
 * read the map data again (from the cache of the browser).
 *
 * Nothing watches a worker nobody has cancelled anything of. Its silence can be a long search,
 * or data on their way over a slow network, and the page cannot tell these from a dead one.
 * The user can: choosing something else cancels the search, and then this time decides.
 */
const PATIENCE_MS = 500
/** A worker that has not even started in this time will not. */
const START_MS = 20_000

interface Pending { readonly ask: SearchQuestion; readonly signal: AbortSignal; readonly resolve: (answer: LegOffers | LegWay | Promise<LegOffers | LegWay>) => void; readonly reject: (error: unknown) => void }

/** The error a fault was on the other side. */
const errorOf = (fault: SearchFault): Error => ('failure' in fault ? new CourseDataError(fault.failure, fault.path) : new Error(fault.message))

const askOf = (searcher: LegSearcher, { ask: { along, leg }, signal }: Pending): Promise<LegOffers | LegWay> =>
  (along ? searcher.way(along, leg, signal) : searcher.offers(leg, signal))

/**
 * A searcher that asks a worker made by `startWorker`, reading the data under `address`.
 * When no worker can be started at all, `direct` answers in the page: slower to work with,
 * but the drawing goes on.
 */
export function createRemoteSearcher(startWorker: () => SearchPort, address: () => string, direct: () => LegSearcher): LegSearcher {
  let port: { readonly worker: SearchPort; isReady: boolean; startTimer?: ReturnType<typeof setTimeout> } | null = null
  let instead: LegSearcher | null = null
  let lastId = 0
  /** Questions without an answer, by their numbers. */
  const pending = new Map<number, Pending>()
  /** Cancelled questions the worker has not ended yet, with the clock that replaces it; none before it is ready. */
  const stuck = new Map<number, ReturnType<typeof setTimeout> | undefined>()

  function letGo() {
    clearTimeout(port?.startTimer)
    port?.worker.terminate()
    port = null
    stuck.forEach((timer) => clearTimeout(timer))
    stuck.clear()
  }

  /** The worker is broken. Before it was ready it never will be; later the next question gets a new one. */
  function onBroken(reason: string) {
    const wasReady = port?.isReady, waiting = [...pending.values()]
    console.error(`[drawing] the search worker ${wasReady ? 'failed' : 'did not start'}: ${reason}`)
    letGo()
    pending.clear()
    if (wasReady) return waiting.forEach(({ reject }) => reject(new Error('The search worker failed')))
    const searcher = instead ??= direct()
    waiting.forEach((question) => question.resolve(askOf(searcher, question)))
  }

  /** Give the worker a while to end the cancelled question `id`, then replace it. */
  const watch = (id: number) => { stuck.set(id, setTimeout(() => { letGo(); if (pending.size) open() }, PATIENCE_MS)) }

  function onMessage(message: FromSearch) {
    if ('ready' in message) {
      clearTimeout(port?.startTimer)
      if (port) port.isReady = true
      // Only now can it hear what was cancelled while it was loading.
      ;[...stuck.keys()].forEach(watch)
      return
    }
    clearTimeout(stuck.get(message.id))
    stuck.delete(message.id)
    const question = pending.get(message.id)
    pending.delete(message.id)
    if ('answer' in message) question?.resolve(message.answer)
    else if ('fault' in message) question?.reject(errorOf(message.fault))
  }

  const post = (message: ToSearch) => port?.worker.postMessage(message)

  /** Start a worker and give it everything that still waits. */
  function open() {
    let worker: SearchPort
    try {
      worker = startWorker()
    } catch (error) {
      return onBroken(error instanceof Error ? error.name : 'unknown')
    }
    const mine = port = { worker, isReady: false, startTimer: setTimeout(() => { if (port === mine) onBroken('no sign of life') }, START_MS) }
    // Messages of a worker that was replaced may still be on their way.
    worker.addEventListener('message', (event) => { if (port === mine) onMessage((event as MessageEvent<FromSearch>).data) })
    worker.addEventListener('error', (event) => { if (port === mine) onBroken((event as ErrorEvent).message || 'it could not be loaded') })
    post({ open: address() })
    pending.forEach(({ ask }, id) => post({ id, ask }))
  }

  function ask(question: SearchQuestion, signal: AbortSignal): Promise<LegOffers | LegWay> {
    const id = lastId += 1
    const answer = new Promise<LegOffers | LegWay>((resolve, reject) => {
      const waiting: Pending = { ask: question, signal, resolve, reject }
      if (instead) return resolve(askOf(instead, waiting))
      pending.set(id, waiting)
      if (port) post({ id, ask: question })
      else open()
    })
    signal.addEventListener('abort', () => {
      if (!pending.delete(id) || !port) return
      post({ id, cancel: true })
      // A worker still loading is not deaf. Replacing it began the download again with every
      // quick click on a slow network (2026-12-31); one that never loads has `startTimer`.
      if (port.isReady) watch(id)
      else stuck.set(id, undefined)
    }, { once: true })
    return unlessAborted(answer, signal)
  }

  return {
    // The host answers a question with `along` by a `LegWay` and any other by `LegOffers`.
    offers: (leg, signal) => ask({ leg }, signal) as Promise<LegOffers>,
    way: (along, leg, signal) => ask({ leg, along }, signal) as Promise<LegWay>,
    close: () => {
      letGo()
      const waiting = [...pending.values()]
      pending.clear()
      waiting.forEach(({ reject }) => reject(new Error('The search was closed')))
      instead?.close()
    },
  }
}

/** The searcher for a reader: a worker for the shipped data, and the page itself for any other reader, which cannot be sent anywhere. */
export function searcherFor(read: typeof readCourseData): LegSearcher {
  if (read !== readCourseData || typeof Worker === 'undefined') return createLegSearcher(read)
  return createRemoteSearcher(
    // Written exactly like this, or Vite does not see that there is a worker to build.
    () => new Worker(new URL('./legSearch.worker.ts', import.meta.url), { type: 'module' }),
    courseDataAddress,
    () => createLegSearcher(read),
  )
}
