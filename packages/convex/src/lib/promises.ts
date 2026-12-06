/**
 * Every promise's value once all have ended, or the first failure: an ask
 * of the session that fails beside others is thrown only after they ended,
 * so none is left writing after its action returned.
 */
export async function allSettledOrThrow<T>(promises: readonly Promise<T>[]): Promise<T[]> {
  const settled = await Promise.allSettled(promises)
  return settled.map((result) => {
    if (result.status === 'rejected') throw result.reason
    return result.value
  })
}
