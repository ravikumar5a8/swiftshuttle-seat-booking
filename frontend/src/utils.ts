import type { BookingItem, EventSummary, HoldItem } from './types.ts';

export const IDEM_KEY_PREFIX = 'swiftshuttle_idem_';
export const SEATS_KEY_PREFIX = 'swiftshuttle_seats_';

export type TripAvailabilityFilter = 'all' | 'available' | 'low' | 'sold-out';
export type TripSortOption = 'newest' | 'departure' | 'availability';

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

export type SeatVisualState = 'available' | 'booked' | 'held';

export interface CoachSeatSlot {
  index: number;
  label: string;
  row: number;
  col: 'A' | 'B' | 'C' | 'D';
  state: SeatVisualState;
}

export interface TripSearchCriteria {
  origin?: string;
  destination?: string;
  departureDate?: string;
  availability?: TripAvailabilityFilter;
  query?: string;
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

export function formatTimeOnly(iso: string | null): string {
  if (!iso) return 'Open';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Open';
  return date.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDateOnly(iso: string | null): string {
  if (!iso) return 'Flexible departure';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Flexible departure';
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export function formatDuration(
  departureIso: string | null,
  arrivalIso: string | null
): string | null {
  if (!departureIso || !arrivalIso) return null;
  const start = new Date(departureIso).getTime();
  const end = new Date(arrivalIso).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return null;
  }
  const totalMins = Math.round((end - start) / 60000);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

export function formatFareInr(priceInr: number | null | undefined): string | null {
  if (typeof priceInr !== 'number' || !Number.isFinite(priceInr) || priceInr <= 0) {
    return null;
  }
  return `₹${Math.round(priceInr).toLocaleString('en-IN')}`;
}

export function toLocalDateKey(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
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
      if (hold.status === 'cancelled' || hold.status === 'expired') {
        storage.removeItem(`${SEATS_KEY_PREFIX}${hold.id}`);
      }
      removed += 1;
    }
  }
  return removed;
}

export function rememberSeatLabels(
  holdId: string,
  labels: ReadonlyArray<string>,
  storage: Pick<StorageLike, 'setItem'> | undefined = typeof localStorage !==
  'undefined'
    ? localStorage
    : undefined
): void {
  if (!storage || labels.length === 0) return;
  storage.setItem(`${SEATS_KEY_PREFIX}${holdId}`, JSON.stringify(labels));
}

export function getRememberedSeatLabels(
  holdId: string,
  storage: Pick<StorageLike, 'getItem'> | undefined = typeof localStorage !==
  'undefined'
    ? localStorage
    : undefined
): string[] {
  if (!storage) return [];
  const raw = storage.getItem(`${SEATS_KEY_PREFIX}${holdId}`);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === 'string')
      : [];
  } catch {
    return [];
  }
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
  return filterTrips(events, {
    query: searchQuery,
    availability: availabilityFilter,
  });
}

export function filterTrips(
  events: ReadonlyArray<EventSummary>,
  criteria: TripSearchCriteria
): EventSummary[] {
  const originFilter = (criteria.origin ?? '').trim().toLowerCase();
  const destFilter = (criteria.destination ?? '').trim().toLowerCase();
  const query = (criteria.query ?? '').trim().toLowerCase();
  const dateFilter = (criteria.departureDate ?? '').trim();
  const availability = criteria.availability ?? 'all';

  return events.filter((ev) => {
    if (availability !== 'all' && getTripAvailabilityState(ev) !== availability) {
      return false;
    }
    if (originFilter && !ev.origin.toLowerCase().includes(originFilter)) {
      return false;
    }
    if (destFilter && !ev.destination.toLowerCase().includes(destFilter)) {
      return false;
    }
    if (dateFilter) {
      const localDate = toLocalDateKey(ev.departureTime);
      if (localDate !== dateFilter) return false;
    }
    if (query) {
      const matches =
        ev.name.toLowerCase().includes(query) ||
        ev.origin.toLowerCase().includes(query) ||
        ev.destination.toLowerCase().includes(query) ||
        ev.organizerName.toLowerCase().includes(query);
      if (!matches) return false;
    }
    return true;
  });
}

export function sortTrips(
  events: ReadonlyArray<EventSummary>,
  sortBy: TripSortOption
): EventSummary[] {
  const copy = [...events];
  if (sortBy === 'availability') {
    return copy.sort((a, b) => b.availableSeats - a.availableSeats);
  }
  if (sortBy === 'departure') {
    return copy.sort((a, b) => {
      if (!a.departureTime && !b.departureTime) return 0;
      if (!a.departureTime) return 1;
      if (!b.departureTime) return -1;
      return (
        new Date(a.departureTime).getTime() - new Date(b.departureTime).getTime()
      );
    });
  }
  return copy.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export function buildCoachSeatLayout(
  event: Pick<
    EventSummary,
    'capacity' | 'availableSeats' | 'activeHeldSeats' | 'confirmedSeats'
  >,
  maxRenderedSeats = 80
): { seats: CoachSeatSlot[]; isPreviewCapped: boolean } {
  const totalVisible = Math.max(0, Math.min(event.capacity, maxRenderedSeats));
  const isPreviewCapped = event.capacity > maxRenderedSeats;

  let bookedCount = Math.max(0, event.confirmedSeats);
  let heldCount = Math.max(0, event.activeHeldSeats);
  let availCount = Math.max(0, event.availableSeats);

  if (isPreviewCapped && event.capacity > 0) {
    availCount =
      event.availableSeats === 0
        ? 0
        : Math.max(
            1,
            Math.min(
              event.availableSeats,
              Math.round((event.availableSeats / event.capacity) * totalVisible)
            )
          );
    const unavailableSlots = totalVisible - availCount;
    const totalUnavailable = event.confirmedSeats + event.activeHeldSeats;
    if (totalUnavailable > 0) {
      bookedCount = Math.round(
        (event.confirmedSeats / totalUnavailable) * unavailableSlots
      );
      heldCount = Math.max(0, unavailableSlots - bookedCount);
    } else {
      bookedCount = 0;
      heldCount = 0;
    }
  }

  const cols: ReadonlyArray<'A' | 'B' | 'C' | 'D'> = ['A', 'B', 'C', 'D'];
  const seats: CoachSeatSlot[] = [];

  for (let i = 0; i < totalVisible; i += 1) {
    const row = Math.floor(i / 4) + 1;
    const col = cols[i % 4];
    let state: SeatVisualState = 'available';
    if (i < bookedCount) {
      state = 'booked';
    } else if (i < bookedCount + heldCount) {
      state = 'held';
    }
    seats.push({
      index: i,
      label: `${row}${col}`,
      row,
      col,
      state,
    });
  }

  return { seats, isPreviewCapped };
}

export function mergeConfirmedBooking(
  holds: ReadonlyArray<HoldItem>,
  bookings: ReadonlyArray<BookingItem>,
  events: ReadonlyArray<EventSummary>,
  confirmed: {
    booking: Omit<BookingItem, 'eventName' | 'origin' | 'destination' | 'departureTime'> &
      Partial<Pick<BookingItem, 'eventName' | 'origin' | 'destination' | 'departureTime'>>;
    hold: Omit<HoldItem, 'eventName' | 'origin' | 'destination' | 'departureTime'> &
      Partial<Pick<HoldItem, 'eventName' | 'origin' | 'destination' | 'departureTime'>>;
  }
): { holds: HoldItem[]; bookings: BookingItem[] } {
  const existingHold = holds.find((h) => h.id === confirmed.hold.id);
  const matchingEvent = events.find((e) => e.id === confirmed.booking.eventId);

  const eventName =
    confirmed.booking.eventName ??
    existingHold?.eventName ??
    matchingEvent?.name ??
    'Bus Trip';
  const origin =
    confirmed.booking.origin ??
    existingHold?.origin ??
    matchingEvent?.origin ??
    '';
  const destination =
    confirmed.booking.destination ??
    existingHold?.destination ??
    matchingEvent?.destination ??
    '';
  const departureTime =
    confirmed.booking.departureTime !== undefined
      ? confirmed.booking.departureTime
      : (existingHold?.departureTime ?? matchingEvent?.departureTime ?? null);

  const nextHold: HoldItem = {
    ...confirmed.hold,
    eventName,
    origin,
    destination,
    departureTime,
  };

  const nextBooking: BookingItem = {
    ...confirmed.booking,
    eventName,
    origin,
    destination,
    departureTime,
  };

  const nextHolds = holds.some((h) => h.id === nextHold.id)
    ? holds.map((h) => (h.id === nextHold.id ? nextHold : h))
    : [nextHold, ...holds];

  const nextBookings = bookings.some((b) => b.id === nextBooking.id)
    ? bookings.map((b) => (b.id === nextBooking.id ? nextBooking : b))
    : [nextBooking, ...bookings];

  return { holds: nextHolds, bookings: nextBookings };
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
