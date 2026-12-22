import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger, forwardRef } from '@nestjs/common';
import { Job } from 'bullmq';
import { withinModeOdds, withinModeSelectionOdds, type BookmakerBooking, type ScoredSelection } from '@myodd/shared';
import { BOOKMAKER_PROVIDER, type BookmakerProvider } from '../bookmaker/bookmaker.provider';
import { SlipsService, type PrepareJob, type BookingJob } from '../slips/slips.service';
import { SlipValidatorService } from '../slips/slip-validator.service';
import { CREATE_BOOKING_QUEUE } from './job.constants';
import { PrismaService } from '../prisma/prisma.service';
import { slipFingerprint } from '../slips/slip-fingerprint';
import { generationFailure } from '../common/generation-error';

@Processor(CREATE_BOOKING_QUEUE, { concurrency: 3 })
export class CreateBookingProcessor extends WorkerHost {
  private readonly logger = new Logger(CreateBookingProcessor.name);
  constructor(
    @Inject(BOOKMAKER_PROVIDER) private readonly bookmaker: BookmakerProvider,
    @Inject(forwardRef(() => SlipsService)) private readonly slips: SlipsService,
    private readonly prisma: PrismaService,
    private readonly validator: SlipValidatorService,
  ) { super(); }

  async process(job: Job) {
    if (job.name === 'prepare-generation') {
      const data = job.data as PrepareJob & { prepared?: Awaited<ReturnType<SlipsService['prepareGeneration']>> };
      try {
        const prepared = data.prepared ?? await this.slips.prepareGeneration(data);
        if (!prepared) return;
        await job.updateData({ ...data, prepared });
        await this.slips.enqueueBookings(data, prepared.config, prepared.candidates);
      } catch (error) {
        if (job.attemptsMade + 1 >= (job.opts.attempts ?? 1)) {
          const message = (error as Error).message || 'Generation failed';
          const providerish = /basketball feed|football feed|SportyBet|rate-?limit|network|timeout/i.test(message);
          await this.slips.failPreparation(data.jobId, message, providerish ? 'PROVIDER_ERROR' : 'UNEXPECTED_ERROR');
        }
        throw error;
      }
      return;
    }
    const data = job.data as BookingJob & { confirmed?: { booking: BookmakerBooking; selections: ScoredSelection[] } };
    const current = await this.prisma.generationJob.findUniqueOrThrow({ where: { id: data.jobId } });
    if (current.completedTasks.includes(job.id!)) return;
    const wanted = Math.max(1, data.config.numberOfSlips || current.requestedCount || 10);
    const alreadySaved = await this.prisma.generatedSlip.count({ where: { groupId: data.groupId } });
    if (alreadySaved >= wanted) {
      await this.slips.settleBooking(job.id!, { ...data, skipSurplus: true });
      return;
    }
    if (data.confirmed) {
      // A database retry saves the already accepted code, without creating another upstream booking.
      await this.slips.settleBooking(job.id!, data, data.confirmed.booking, data.confirmed.selections);
      return;
    }
    const confirmation = await this.prisma.trainingEvent.findUnique({ where: { eventKey: `${job.id}:booking-confirmed` } });
    if (confirmation) {
      const accepted = confirmation.payload as unknown as { booking: BookmakerBooking; selections: ScoredSelection[] };
      await this.slips.settleBooking(job.id!, data, accepted.booking, accepted.selections);
      return;
    }
    const started = await this.prisma.trainingEvent.findUnique({ where: { eventKey: `${job.id}:booking-started` } });
    if (started) {
      await this.slips.settleBooking(job.id!, { ...data, failure: { code: 'BOOKING_UNCERTAIN', message: 'A prior booking attempt could not be confirmed after interruption. It will not be created again automatically.', retryable: false } });
      return;
    }
    let upstreamBooking: BookmakerBooking | undefined;
    let bookingStarted = false;
    let accepted: { booking: BookmakerBooking; selections: ScoredSelection[] };
    try {
      // Reuse the listing snapshot (corners / excluded goals live there). Per-event boards omit them.
      // Pass ticket selections so any rate-limit gaps can be backfilled by event id.
      const listing = await this.slips.fixturesForValidation(data.config, data.selections);
      const selections = await this.validator.validate(
        data.selections,
        data.config,
        listing,
        fixtures => this.slips.audit(data, 'VALIDATION_SNAPSHOT', { taskId: job.id, fixtures }, `${job.id}:validation:${job.attemptsMade}`),
      );
      if (!selections) throw new Error('Selections no longer satisfy market availability or requested filters');
      await this.slips.audit(data, 'BOOKING_ATTEMPT', { taskId: job.id, selections, timestamp: new Date().toISOString() });
      // A durable write barrier prevents worker restarts from blindly repeating a provider POST.
      await this.slips.audit(data, 'BOOKING_STARTED', { taskId: job.id }, `${job.id}:booking-started`);
      bookingStarted = true;
      const booking = await this.bookmaker.createBooking(selections);
      upstreamBooking = booking;
      if (booking.selections.some(s => s.isActive === false || (s.kickoffAt && new Date(s.kickoffAt).getTime() <= Date.now()))) throw new Error('SportyBet marked this code unavailable');
      if (booking.unavailableOutcomes.length || !booking.selections.length || slipFingerprint(booking.selections) !== slipFingerprint(selections)) {
        throw new Error('SportyBet did not confirm the requested selections');
      }
      const confirmed = selections.map(s => {
        const accepted = booking.selections.find(b => b.eventId === s.eventId && b.marketId === s.marketId && b.outcomeId === s.outcomeId && b.specifier === s.specifier)!;
        if (!Number.isFinite(accepted.odds) || !withinModeSelectionOdds(accepted.odds!, data.config.riskMode, accepted.marketName ?? s.marketName, accepted.selectionName ?? s.selectionName, data.config.minimumOdds)) throw new Error('SportyBet did not confirm valid odds');
        return { ...s, odds: accepted.odds };
      });
      const totalOdds = Math.round(confirmed.reduce((n, s) => n * s.odds!, 1) * 100) / 100;
      // Tiny booking-time drift only after the candidate was already inside the requested range.
      const floor = data.config.minimumOdds * 0.99;
      if (totalOdds < floor || (data.config.maximumOdds != null && totalOdds > data.config.maximumOdds)) {
        throw new Error('Confirmed odds are outside requested range');
      }
      if (data.config.riskMode && totalOdds >= data.config.minimumOdds && !withinModeOdds(totalOdds, data.config.riskMode)) {
        throw new Error('Confirmed odds are outside requested range');
      }
      accepted = { booking, selections: confirmed };
    } catch (error) {
      const failure = generationFailure(error, bookingStarted);
      this.logger.warn(`Booking ${job.id} failed: ${failure.code}`);
      await this.slips.audit(data, 'BOOKING_REJECTED', { taskId: job.id, failure, upstreamBooking: upstreamBooking ?? null });
      await this.slips.settleBooking(job.id!, { ...data, failure });
      return;
    }
    // Keep accepted codes in either durable store before settling the database transaction.
    // Queue reconstruction can recover the confirmation even after Redis work is lost.
    try { await this.slips.audit(data, 'BOOKING_CONFIRMED', accepted, `${job.id}:booking-confirmed`); }
    catch { await job.updateData({ ...data, confirmed: accepted }); }
    await this.slips.settleBooking(job.id!, data, accepted.booking, accepted.selections);
  }
}
