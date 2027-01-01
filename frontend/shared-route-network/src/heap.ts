/**
 * A binary heap of numbers with a rank: the one with the lowest rank comes out first.
 * The search keeps the states it still has to look at in it. Two flat arrays and no object
 * per entry: a long leg puts a million states in, and that many small objects cost more
 * time to make than the search itself.
 */
export class Heap {
  private readonly values: number[] = []
  private readonly ranks: number[] = []
  /** The rank of what `pop` gave last. */
  rank = 0

  /** Put a value in. The same value may be there several times, with different ranks. */
  push(value: number, rank: number): void {
    const { values, ranks } = this
    let i = values.length
    values.push(value); ranks.push(rank)
    for (let up = (i - 1) >> 1; i > 0 && ranks[up] > rank; up = (i - 1) >> 1) {
      values[i] = values[up]; ranks[i] = ranks[up]
      i = up
    }
    values[i] = value; ranks[i] = rank
  }

  /** Take out the value with the lowest rank, which is then in `rank`. undefined when nothing is left. */
  pop(): number | undefined {
    const { values, ranks } = this
    if (!values.length) return undefined
    const top = values[0]
    this.rank = ranks[0]
    // The last one goes to the top and sinks to its place.
    const value = values.pop()!, rank = ranks.pop()!
    if (!values.length) return top
    const size = values.length
    let i = 0
    for (;;) {
      let low = 2 * i + 1
      if (low >= size) break
      if (low + 1 < size && ranks[low + 1] < ranks[low]) low += 1
      if (ranks[low] >= rank) break
      values[i] = values[low]; ranks[i] = ranks[low]
      i = low
    }
    values[i] = value; ranks[i] = rank
    return top
  }
}
