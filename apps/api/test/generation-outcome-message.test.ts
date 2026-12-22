import { expect, it } from 'vitest';
import { generationConfigSchema, type GenerationOutcome } from '@myodd/shared';
import { generationOutcomeMessage } from '../../web/src/lib/generation-outcome-message';
import type { GenerationReport } from '../../web/src/lib/api';

const shortage: GenerationOutcome = { requestId: 'test', status: 'empty', requested: 10, generated: 0, failed: 10, errors: [{ code: 'SHORTAGE', message: 'Search found no candidates.', retryable: false }] };
function report(eligibleEvents: number, minimumOdds = 10000, maximumOdds: number | null = 10000): GenerationReport {
  return { notices: [], diagnostics: { requestedSlips: 10, foundSlips: 0, eligibleEvents, selectionPool: eligibleEvents * 2, oddsBounds: null }, effectiveConfig: generationConfigSchema.parse({ minimumOdds, maximumOdds }) };
}
it('uses an empty-match explanation only when measured eligibility is zero', () => {
  expect(generationOutcomeMessage(shortage, report(0))).toContain('No eligible matches');
  expect(generationOutcomeMessage(shortage)).toContain('requested odds and options');
  expect(generationOutcomeMessage(shortage, report(101, 100, 5000000))).toContain('requested odds and options');
});
it('explains an exact-odds search failure without claiming the match pool is empty', () => {
  const message = generationOutcomeMessage(shortage, report(101));
  expect(message).toContain('exactly 10,000 odds');
  expect(message).toContain('wider odds range');
  expect(message).not.toContain('No eligible matches');
});
it('explains an unreachable ticket-odds floor without emitting tickets below Min', () => {
  const message = generationOutcomeMessage(shortage, {
    notices: ['Requested ticket odds from 300+ could not be reached with this slate (pool max ~190). Change the match days or lower Min. Tickets below the requested floor were not created.'],
    diagnostics: { requestedSlips: 10, foundSlips: 0, eligibleEvents: 200, selectionPool: 200, oddsBounds: { minimum: 1.3, maximum: 190, requestedFloor: 300, unreachableFloor: true } },
    effectiveConfig: generationConfigSchema.parse({ minimumOdds: 300, maximumOdds: null }),
  });
  expect(message).toContain('from 300+');
  expect(message).toContain('pool max ~190');
  expect(message).not.toContain('No eligible matches');
});
it('does not blame uniqueness when Lagos packing found no tickets', () => {
  const message = generationOutcomeMessage(shortage, {
    notices: [
      'Lagos Life packed 0 of 10 long tickets from 73 Statsman-eligible games (floor 500+, ≤20 legs). Widen the date range or wait for a deeper eligible slate — listing size alone is not enough after pick gates.',
      'Fewer tickets are available without repeating exact selections or changing your constraints.',
    ],
    diagnostics: { requestedSlips: 10, foundSlips: 0, eligibleEvents: 73, selectionPool: 638, oddsBounds: { minimum: 1.1, maximum: 1389.6 } },
    effectiveConfig: generationConfigSchema.parse({ minimumOdds: 500, maximumOdds: null, riskMode: 'LAGOS_LIFE' }),
  });
  expect(message).toContain('packed 0 of 10');
  expect(message).not.toContain('without repeating');
});
it('distinguishes bookmaker validation and connectivity failures from search shortages', () => {
  const withCode = (code: 'UNAVAILABLE_MARKET' | 'NETWORK_ERROR') => ({ ...shortage, status: 'failed' as const, errors: [{ code, message: '', retryable: true }] });
  expect(generationOutcomeMessage(withCode('UNAVAILABLE_MARKET'), report(101))).toContain('could not be confirmed');
  expect(generationOutcomeMessage(withCode('NETWORK_ERROR'), report(0))).toContain('provider could not complete');
});
