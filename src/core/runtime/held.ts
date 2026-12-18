import type { AuditOutcome } from '../rubric/index.ts'

/**
 * The phrase every held outcome carries. The rubric contract has no structural held marker: a
 * check reports held scope, which it never opened, as an INFO outcome whose message says
 * `held, not evaluated` (`ki-repo` standard 4.1.5, "Held paths"). Catalogues place the phrase
 * freely: leading the message, after the held path (`docs/private is held, not evaluated: ...`)
 * or after a clause naming what holds it. This is the one place the host reads that convention;
 * replace it with a contract field once the rubric contract carries one.
 */
const HELD_NOT_EVALUATED = 'held, not evaluated'

/** Whether an audit outcome reports held scope, which was named but never read or evaluated. */
export const isHeldOutcome = (outcome: Pick<AuditOutcome, 'status' | 'message'>): boolean =>
  outcome.status === 'INFO' && outcome.message.includes(HELD_NOT_EVALUATED)
