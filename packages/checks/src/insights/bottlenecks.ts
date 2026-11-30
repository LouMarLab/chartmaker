/**
 * The Bottlenecks sheet's cause texts (rebalancing workbook rows 54–61, verbatim; docs/CHECKS.md §8.1), reused as
 * suggested next steps by the insight engine.
 *
 * @packageDocumentation
 */

/** One cause row: how the workbook recognises it, how to confirm it, and the fix / prevent text. */
export interface BottleneckCause {
  cause: string;
  recognise: string;
  confirm: string;
  fix: string;
  prevent: string;
}

/** The seven causes, verbatim. */
export const BOTTLENECK_CAUSES: Readonly<Record<string, BottleneckCause>> = {
  'Not enough capacity': {
    cause: 'Not enough capacity',
    recognise:
      'The weekly rate needed to hold the P6 finish is higher than the best rate the trade has sustained for 13 weeks ("Needed ÷ capacity" above 100%).',
    confirm:
      'Compare the current roster and approved hires for the trade with the "Rate needed" figure. Check subcontract and overtime options.',
    fix: 'Fix: Add people, overtime or subcontract for the quarters shown; or accept the later finish and re-date successors in P6.',
    prevent:
      'Prevent: Size each crew from the remaining-hours curve at every update, and start hiring one lead time ahead of the peak.',
  },
  'Overdue work dated on the data date': {
    cause: 'Overdue work dated on the data date',
    recognise:
      "At least half of the trade's peak backlog is hours that P6 dates in the first week: unfinished, out-of-sequence or zero-duration work stacked on the data date.",
    confirm:
      'In P6, filter the trade for Remaining Finish within a week of the data date. List the not-started and zero-duration activities.',
    fix: 'Fix: Re-status progress and give the work realistic remaining durations and dates.',
    prevent:
      'Prevent: Status every open activity at each update; never leave remaining hours on an activity with no remaining duration.',
  },
  'Peak overload (timing)': {
    cause: 'Peak overload (timing)',
    recognise:
      'The total fits within capacity, but some quarters ask for more than the trade can deliver, and the excess is not overdue work.',
    confirm:
      "Look at the trade's quarterly chart (section 2). Check float on the activities in the peak quarters.",
    fix: 'Fix: Level within float, split long activities, or let the lower-priority hull wait.',
    prevent: 'Prevent: Resource-level the P6 schedule against trade capacity before it is issued.',
  },
  'Hours growing beyond budget': {
    cause: 'Hours growing beyond budget',
    recognise:
      'Completed or in-progress work has used 15% or more above its budget, so the remaining hours are probably understated.',
    confirm:
      'Compare budget and actual hours by activity; review rework and change codes (607, 655) and the reasons recorded.',
    fix: 'Fix: Re-estimate the remaining work for the trade, or raise its margin on Inputs.',
    prevent: 'Prevent: Feed actual hours per activity back into the estimate for the next hull.',
  },
  'Crew below its proven rate': {
    cause: 'Crew below its proven rate',
    recognise: 'The trade is booking less than 60% of the best rate it has sustained.',
    confirm:
      "Compare today's headcount with the headcount in its best quarter (Capacity sheet shows when that was).",
    fix: 'Fix: Rebuild or transfer in the crew before the peak quarter.',
    prevent: 'Prevent: Keep a staffing plan by trade that follows the demand curve.',
  },
  'Shared with other hulls': {
    cause: 'Shared with other hulls',
    recognise: "30% or more of the trade's recent hours went to hulls outside these three.",
    confirm: 'Review the remaining work for this trade on the other hulls.',
    fix: 'Fix: Agree priorities across hulls and adjust "Reserved for other hulls" on Inputs.',
    prevent: 'Prevent: Plan trade capacity yard-wide rather than hull by hull.',
  },
  'No float': {
    cause: 'No float',
    recognise:
      "30% or more of the trade's remaining hours are on activities with zero or negative total float.",
    confirm: "List the trade's zero-float activities in P6 and confirm the logic driving them.",
    fix: 'Fix: Protect these activities first when capacity is short.',
    prevent: 'Prevent: Review float trends by trade at each update.',
  },
};

/** "Confirm: … Fix: … Prevent: …" next-step text of a cause (empty for an unknown cause). */
export function causeNextStep(cause: string): string {
  const c = BOTTLENECK_CAUSES[cause];
  return c ? `Confirm: ${c.confirm} ${c.fix} ${c.prevent}` : '';
}
