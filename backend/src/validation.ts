import { z } from 'zod';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

export const signupSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  email: z.string().trim().email('Valid email is required').max(160),
  password: z
    .string()
    .min(6, 'Password must be at least 6 characters')
    .max(128),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required').max(160),
  password: z.string().min(1, 'Password is required').max(128),
});

export const createEventSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Route/trip name must be at least 2 characters')
    .max(140),
  origin: z.string().trim().max(100).optional().default(''),
  destination: z.string().trim().max(100).optional().default(''),
  operatorName: z.string().trim().max(100).optional().default(''),
  coachType: z.string().trim().max(60).optional().default('AC Seater'),
  departureTime: z
    .string()
    .datetime({ offset: true })
    .optional()
    .nullable(),
  arrivalTime: z
    .string()
    .datetime({ offset: true })
    .optional()
    .nullable(),
  priceInr: z
    .number()
    .int('Ticket price must be a whole integer')
    .min(0, 'Ticket price cannot be negative')
    .max(100000, 'Ticket price cannot exceed 100,000')
    .optional()
    .default(0),
  capacity: z
    .number()
    .int('Capacity must be a whole integer')
    .min(1, 'Capacity must be at least 1')
    .max(100000, 'Capacity cannot exceed 100,000'),
});

export const createHoldSchema = z.object({
  seats: z
    .number()
    .int('Seats must be a whole integer')
    .min(1, 'Must hold at least 1 seat')
    .max(100000, 'Requested seats out of range'),
  ttlSeconds: z
    .number()
    .int('ttlSeconds must be a whole integer')
    .min(1, 'TTL must be at least 1 second')
    .max(600, 'TTL cannot exceed 600 seconds')
    .optional(),
});
