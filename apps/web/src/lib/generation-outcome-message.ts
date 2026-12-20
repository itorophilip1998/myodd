import { exactOdds, type GenerationOutcome } from '@myodd/shared';
import type { GenerationReport } from './api';

/** Short user-facing note when odds or uniqueness prevented the requested collection. */
export function generationConstraintNote(report?: GenerationReport | null) {
  if (!report) return null;
  const bounds = report.diagnostics?.oddsBounds as { minimum?: number; maximum?: number; requestedFloor?: number; unreachableFloor?: boolean } | null;
  const requested = bounds?.requestedFloor ?? report.effectiveConfig?.minimumOdds;
  if (bounds?.unreachableFloor || (requested != null && bounds?.maximum != null && requested > bounds.maximum + 1e-9 && (report.diagnostics?.foundSlips ?? 0) === 0)) {
    return `Requested ticket odds from ${requested}+ could not be reached with this slate (pool max ~${bounds?.maximum ?? '?'}). Change the match days or lower Min.`;
  }
  const found = report.diagnostics?.foundSlips ?? 0;
  const requestedSlips = report.diagnostics?.requestedSlips ?? 0;
  const priorNote = report.notices?.find(note => /previously generated ticket/i.test(note));
  if (priorNote && found < requestedSlips) return priorNote;
  const uniqueNote = report.notices?.find(note => /without repeating/i.test(note));
  if (uniqueNote && found > 0 && found < requestedSlips) return uniqueNote;
  const packedNote = report.notices?.find(note => /packed \d+ of \d+/i.test(note));
  if (found === 0 && packedNote) return packedNote;
  return null;
}

/** Explain the failure using measured eligibility, rather than treating every shortage as an empty match pool. */
export function generationOutcomeMessage(outcome: GenerationOutcome, report?: GenerationReport | null) {
  const codes = new Set(outcome.errors.map(error => error.code));
  if (codes.has('BOOKING_UNCERTAIN')) return 'The provider has not confirmed this booking. Check its status before trying again.';
  if (codes.has('INVALID_CODE') || codes.has('UNAVAILABLE_CODE')) return 'This booking code is unavailable. Check the code or try another request.';
  if (codes.has('PROVIDER_ERROR') || codes.has('NETWORK_ERROR')) {
    const detail = outcome.errors.map(error => error.message).find(Boolean);
    if (detail && /basketball feed|rate-?limit/i.test(detail)) {
      return detail.includes('rate')
        ? 'SportyBet rate-limited basketball requests. Wait a few seconds and try Basketball Mode again.'
        : 'The basketball fixture feed was unavailable. Please try Basketball Mode again shortly.';
    }
    return 'The provider could not complete this request. Please try again shortly.';
  }
  if (outcome.errors.some(error => /AI_API_KEY is required/i.test(error.message))) return 'The instruction service is not configured. Add an API key in .env, or set AI_PROVIDER=rules, then restart.';
  if (codes.has('UNAVAILABLE_MARKET')) return 'The requested selections or odds could not be confirmed. Adjust your filters and try again.';
  if (![...codes].some(code => code !== 'SHORTAGE') && (outcome.status === 'empty' || codes.has('SHORTAGE'))) {
    if (report?.diagnostics?.eligibleEvents === 0) return 'No eligible matches were available for this request. Try another match day or adjust your options.';
    const constraint = generationConstraintNote(report);
    if (constraint) return constraint;
    const config = report?.effectiveConfig;
    if (config && config.minimumOdds === config.maximumOdds) return `No tickets were found at exactly ${exactOdds(config.minimumOdds)} odds. Use a wider odds range or adjust your options.`;
    return 'No tickets were found within your requested odds and options. Widen the odds range or adjust your options.';
  }
  return 'We could not complete this request. Please try again or adjust your options.';
}
