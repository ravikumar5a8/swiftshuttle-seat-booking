import type { BookingItem, EventSummary, HoldItem, User } from './types.ts';

const TOKEN_STORAGE_KEY = 'swiftshuttle_auth_token';

let serverClockOffsetMs = 0;

export function syncServerClockOffset(
  serverTimeHeader: string | null,
  clientNowMs: number = Date.now()
): void {
  if (!serverTimeHeader) return;
  const parsed = Date.parse(serverTimeHeader);
  if (Number.isFinite(parsed)) {
    serverClockOffsetMs = parsed - clientNowMs;
  }
}

export function getServerNowMs(clientNowMs: number = Date.now()): number {
  return clientNowMs + serverClockOffsetMs;
}

export function resetServerClockOffset(): void {
  serverClockOffsetMs = 0;
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {}
): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    ...(options.headers ?? {}),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(path, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  syncServerClockOffset(res.headers.get('X-Server-Time'));

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errObj = payload?.error;
    throw new ApiError(
      res.status,
      errObj?.code ?? 'REQUEST_FAILED',
      errObj?.message ?? `Request failed with status ${res.status}`
    );
  }
  return payload as T;
}

export const api = {
  signup(data: { name: string; email: string; password: string }) {
    return request<{ token: string; user: User }>('/api/auth/signup', {
      method: 'POST',
      body: data,
    });
  },
  login(data: { email: string; password: string }) {
    return request<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: data,
    });
  },
  me() {
    return request<{ user: User }>('/api/auth/me');
  },
  listEvents() {
    return request<{ events: EventSummary[] }>('/api/events');
  },
  getEvent(eventId: string) {
    return request<{ event: EventSummary }>(`/api/events/${eventId}`);
  },
  createEvent(data: {
    name: string;
    origin: string;
    destination: string;
    operatorName?: string;
    coachType?: string;
    departureTime: string | null;
    arrivalTime?: string | null;
    priceInr?: number;
    capacity: number;
  }) {
    return request<{ event: EventSummary }>('/api/events', {
      method: 'POST',
      body: data,
    });
  },
  createHold(eventId: string, seats: number, ttlSeconds = 120) {
    return request<{ hold: HoldItem; availableSeats: number }>(
      `/api/events/${eventId}/holds`,
      {
        method: 'POST',
        body: { seats, ttlSeconds },
      }
    );
  },
  confirmHold(holdId: string, idempotencyKey: string) {
    return request<{ booking: BookingItem; hold: HoldItem; replayed: boolean }>(
      `/api/holds/${holdId}/confirm`,
      {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey },
      }
    );
  },
  cancelHold(holdId: string) {
    return request<{ hold: HoldItem; availableSeats: number }>(
      `/api/holds/${holdId}/cancel`,
      {
        method: 'POST',
      }
    );
  },
  cancelBooking(bookingId: string) {
    return request<{ booking: BookingItem; availableSeats: number }>(
      `/api/bookings/${bookingId}/cancel`,
      {
        method: 'POST',
      }
    );
  },
  getMyBookings() {
    return request<{ holds: HoldItem[]; bookings: BookingItem[] }>('/api/my-bookings');
  },
};
