/** A count and its noun, agreeing: "1 round", "2 rounds", "1 day", "3 days". */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`
}
