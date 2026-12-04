import { Router, Request, Response, NextFunction } from 'express';
import { Database } from '../db/database.js';
import { AuthenticatedRequest, requireAuth } from '../auth.js';
import { parsePositiveIntEnv } from '../config.js';
import { AppError } from '../errors.js';
import {
  createEventSchema,
  createHoldSchema,
  isValidUuid,
} from '../validation.js';
import {
  cancelBooking,
  cancelHold,
  confirmHold,
  createEvent,
  createHold,
  getEventById,
  getMyBookings,
  listEvents,
} from '../services/bookingService.js';

function asyncHandler(
  fn: (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ) => Promise<void>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req as AuthenticatedRequest, res, next).catch(next);
  };
}

function requireUuidParam(value: string, label: string): string {
  if (!isValidUuid(value)) {
    throw new AppError(400, 'INVALID_ID', `Invalid ${label} ID format`);
  }
  return value;
}

export function createBookingRouter(
  db: Database,
  options: { defaultTtlSeconds?: number } = {}
): Router {
  const router = Router();
  const defaultTtlSeconds =
    options.defaultTtlSeconds ??
    parsePositiveIntEnv(
      process.env.DEFAULT_HOLD_TTL_SECONDS,
      120,
      1,
      600,
      'DEFAULT_HOLD_TTL_SECONDS'
    );

  router.use(requireAuth);

  router.get(
    '/events',
    asyncHandler(async (_req, res) => {
      const events = await listEvents(db);
      res.json({ events });
    })
  );

  router.get(
    '/events/:eventId',
    asyncHandler(async (req, res) => {
      const eventId = requireUuidParam(req.params.eventId, 'event');
      const event = await getEventById(db, eventId);
      res.json({ event });
    })
  );

  router.post(
    '/events',
    asyncHandler(async (req, res) => {
      const parsed = createEventSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          parsed.error.errors[0]?.message ?? 'Invalid event payload'
        );
      }

      const event = await createEvent(db, {
        organizerId: req.user!.id,
        name: parsed.data.name,
        origin: parsed.data.origin,
        destination: parsed.data.destination,
        operatorName: parsed.data.operatorName,
        coachType: parsed.data.coachType,
        departureTime: parsed.data.departureTime ?? null,
        arrivalTime: parsed.data.arrivalTime ?? null,
        priceInr: parsed.data.priceInr,
        capacity: parsed.data.capacity,
      });

      res.status(201).json({ event });
    })
  );

  router.post(
    '/events/:eventId/holds',
    asyncHandler(async (req, res) => {
      const eventId = requireUuidParam(req.params.eventId, 'event');
      const parsed = createHoldSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          parsed.error.errors[0]?.message ?? 'Invalid hold payload'
        );
      }

      const ttlSeconds = parsed.data.ttlSeconds ?? defaultTtlSeconds;
      const result = await createHold(db, {
        eventId,
        userId: req.user!.id,
        seats: parsed.data.seats,
        ttlSeconds,
      });

      res.status(201).json(result);
    })
  );

  router.post(
    '/holds/:holdId/confirm',
    asyncHandler(async (req, res) => {
      const holdId = requireUuidParam(req.params.holdId, 'hold');
      const rawKey =
        req.header('idempotency-key') ??
        (typeof req.body?.idempotencyKey === 'string'
          ? req.body.idempotencyKey
          : '');
      const idempotencyKey = rawKey.trim();

      if (!idempotencyKey || idempotencyKey.length > 128) {
        throw new AppError(
          400,
          'IDEMPOTENCY_KEY_REQUIRED',
          'A non-empty Idempotency-Key header (or idempotencyKey field, max 128 chars) is required'
        );
      }

      const result = await confirmHold(db, {
        holdId,
        userId: req.user!.id,
        idempotencyKey,
      });

      res.status(result.status).json(result.body);
    })
  );

  const handleCancelHold = asyncHandler(async (req, res) => {
    const holdId = requireUuidParam(req.params.holdId, 'hold');
    const result = await cancelHold(db, {
      holdId,
      userId: req.user!.id,
    });
    res.json(result);
  });

  router.post('/holds/:holdId/cancel', handleCancelHold);
  router.delete('/holds/:holdId', handleCancelHold);

  const handleCancelBooking = asyncHandler(async (req, res) => {
    const bookingId = requireUuidParam(req.params.bookingId, 'booking');
    const result = await cancelBooking(db, {
      bookingId,
      userId: req.user!.id,
    });
    res.json(result);
  });

  router.post('/bookings/:bookingId/cancel', handleCancelBooking);
  router.delete('/bookings/:bookingId', handleCancelBooking);

  router.get(
    '/my-bookings',
    asyncHandler(async (req, res) => {
      const data = await getMyBookings(db, req.user!.id);
      res.json(data);
    })
  );

  return router;
}
