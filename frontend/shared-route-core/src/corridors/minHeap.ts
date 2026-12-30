/** A queue that always gives the smallest item first. */
export type MinHeap<T> = {
  push: (item: T) => void
  /** Remove and return the smallest item, undefined when the queue is empty. */
  pop: () => T | undefined
}

/**
 * An empty queue ordered by `isBefore`. Items that are equal by it come out in any
 * order, so it should leave no ties where the order matters.
 */
export function minHeap<T>(isBefore: (a: T, b: T) => boolean): MinHeap<T> {
  // A binary heap: the children of item i are at 2i + 1 and 2i + 2.
  const items: T[] = []
  return {
    push(item) {
      let at = items.length
      items.push(item)
      while (at > 0) {
        const parent = (at - 1) >> 1
        if (!isBefore(item, items[parent])) break
        items[at] = items[parent]
        at = parent
      }
      items[at] = item
    },
    pop() {
      const smallest = items[0]
      const last = items.pop()
      if (items.length === 0 || last === undefined) return smallest
      let at = 0
      for (;;) {
        let child = 2 * at + 1
        if (child >= items.length) break
        if (child + 1 < items.length && isBefore(items[child + 1], items[child])) child++
        if (!isBefore(items[child], last)) break
        items[at] = items[child]
        at = child
      }
      items[at] = last
      return smallest
    },
  }
}
