import type { BookingItem, EventSummary, HoldItem } from './types.ts';

export const IDEM_KEY_PREFIX = 'swiftshuttle_idem_';

export type TripAvailabilityFilter = 'all' | 'available' | 'low' | 'sold-out';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface FleetMetrics {
  totalTrips: number;
  totalCapacity: number;
  totalAvailable: number;
  totalHeld: number;
  totalConfirmed: number;
  activeHoldCount: number;
  confirmedBookingCount: number;
}

export function formatCountdown(
  expiresAtIso: string,
  nowMs: number
): {
  text: string;
  secondsLeft: number;
} {
  const expiresMs = new Date(expiresAtIso).getTime();
  const diffMs = Number.isFinite(expiresMs) ? expiresMs - nowMs : 0;
  const secondsLeft = Math.max(0, Math.floor(diffMs / 1000));
  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;
  return {
    text: `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`,
    secondsLeft,
  };
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return 'Flexible schedule';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Flexible schedule';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatSyncTime(timestampMs: number | null): string {
  if (timestampMs === null || !Number.isFinite(timestampMs)) {
    return 'Not synced';
  }
  return new Date(timestampMs).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function getOrCreateIdempotencyKey(
  holdId: string,
  storage: StorageLike | undefined = typeof localStorage !== 'undefined'
    ? localStorage
    : undefined
): string {
  const storageKey = `${IDEM_KEY_PREFIX}${holdId}`;
  const existing = storage?.getItem(storageKey);
  if (existing) return existing;
  const created =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? `confirm-${crypto.randomUUID()}`
      : `confirm-${holdId}-${Date.now()}`;
  storage?.setItem(storageKey, created);
  return created;
}

export function cleanupResolvedIdempotencyKeys(
  holds: ReadonlyArray<Pick<HoldItem, 'id' | 'status'>>,
  storage: Pick<StorageLike, 'removeItem'> | undefined = typeof localStorage !==
  'undefined'
    ? localStorage
    : undefined
): number {
  if (!storage) return 0;
  let removed = 0;
  for (const hold of holds) {
    if (hold.status !== 'active') {
      storage.removeItem(`${IDEM_KEY_PREFIX}${hold.id}`);
      removed += 1;
    }
  }
  return removed;
}

export function parseDepartureTimeToIso(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error('Please enter a valid departure date and time');
  }
  return parsed.toISOString();
}

export function parseRequestedSeats(
  raw: string | number,
  availableSeats: number
): { ok: true; seats: number } | { ok: false; message: string } {
  const text = String(raw).trim();
  if (!/^\d+$/.test(text)) {
    return { ok: false, message: 'Enter a whole number of seats (at least 1).' };
  }
  const seats = Number(text);
  if (!Number.isSafeInteger(seats) || seats < 1) {
    return { ok: false, message: 'Must request at least 1 seat.' };
  }
  if (seats > availableSeats) {
    return {
      ok: false,
      message: `Only ${availableSeats} seat(s) available on this trip.`,
    };
  }
  return { ok: true, seats };
}

export function getTripAvailabilityState(
  event: Pick<EventSummary, 'availableSeats' | 'capacity'>
): 'sold-out' | 'low' | 'available' {
  if (event.availableSeats <= 0) return 'sold-out';
  const lowThreshold = Math.max(2, Math.floor(event.capacity * 0.2));
  if (event.availableSeats <= lowThreshold) return 'low';
  return 'available';
}

export function filterEvents(
  events: ReadonlyArray<EventSummary>,
  searchQuery: string,
  availabilityFilter: TripAvailabilityFilter
): EventSummary[] {
  const query = searchQuery.trim().toLowerCase();
  return events.filter((ev) => {
    if (availabilityFilter !== 'all') {
      const state = getTripAvailabilityState(ev);
      if (state !== availabilityFilter) return false;
    }
    if (!query) return true;
    return (
      ev.name.toLowerCase().includes(query) ||
      ev.origin.toLowerCase().includes(query) ||
      ev.destination.toLowerCase().includes(query) ||
      ev.organizerName.toLowerCase().includes(query)
    );
  });
}

export function computeFleetMetrics(
  events: ReadonlyArray<EventSummary>,
  holds: ReadonlyArray<Pick<HoldItem, 'status'>>,
  bookings: ReadonlyArray<Pick<BookingItem, 'status'>>
): FleetMetrics {
  let totalCapacity = 0;
  let totalAvailable = 0;
  let totalHeld = 0;
  let totalConfirmed = 0;

  for (const ev of events) {
    totalCapacity += ev.capacity;
    totalAvailable += ev.availableSeats;
    totalHeld += ev.activeHeldSeats;
    totalConfirmed += ev.confirmedSeats;
  }

  return {
    totalTrips: events.length,
    totalCapacity,
    totalAvailable,
    totalHeld,
    totalConfirmed,
    activeHoldCount: holds.filter((h) => h.status === 'active').length,
    confirmedBookingCount: bookings.filter((b) => b.status === 'confirmed').length,
  };
}
