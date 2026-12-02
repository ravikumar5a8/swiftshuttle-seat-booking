import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ApiError, getStoredToken, setStoredToken } from './api';
import { BookingItem, EventSummary, HoldItem, User } from './types';

type Tab = 'browse' | 'my-bookings';

function formatCountdown(expiresAtIso: string, nowMs: number): {
  text: string;
  secondsLeft: number;
} {
  const diffMs = new Date(expiresAtIso).getTime() - nowMs;
  const secondsLeft = Math.max(0, Math.floor(diffMs / 1000));
  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;
  return {
    text: `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`,
    secondsLeft,
  };
}

function getOrCreateIdempotencyKey(holdId: string): string {
  const storageKey = `swiftshuttle_idem_${holdId}`;
  const existing = localStorage.getItem(storageKey);
  if (existing) return existing;
  const created =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? `confirm-${crypto.randomUUID()}`
      : `confirm-${holdId}-${Date.now()}`;
  localStorage.setItem(storageKey, created);
  return created;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return 'Flexible schedule';
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [authForm, setAuthForm] = useState({ name: '', email: '', password: '' });

  const [tab, setTab] = useState<Tab>('browse');
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [holds, setHolds] = useState<HoldItem[]>([]);
  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [seatInputs, setSeatInputs] = useState<Record<string, number>>({});

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newTrip, setNewTrip] = useState({
    name: '',
    origin: '',
    destination: '',
    departureTime: '',
    capacity: 20,
  });

  const [loadingAction, setLoadingAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const clearBanner = () => {
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  const refreshData = useCallback(async () => {
    if (!getStoredToken()) return;
    try {
      const [evRes, myRes] = await Promise.all([
        api.listEvents(),
        api.getMyBookings(),
      ]);
      setEvents(evRes.events);
      setHolds(myRes.holds);
      setBookings(myRes.bookings);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setStoredToken(null);
        setUser(null);
      }
    }
  }, []);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setAuthChecking(false);
      return;
    }
    api
      .me()
      .then((res) => {
        setUser(res.user);
      })
      .catch(() => {
        setStoredToken(null);
      })
      .finally(() => {
        setAuthChecking(false);
      });
  }, []);

  useEffect(() => {
    if (!user) return;
    refreshData();
    const poll = setInterval(refreshData, 4000);
    return () => clearInterval(poll);
  }, [user, refreshData]);

  // 1-second tick for TTL countdowns
  useEffect(() => {
    if (!user) return;
    const ticker = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(ticker);
  }, [user]);

  // Trigger immediate server sync when an active hold hits 0s locally
  const hasJustExpiredHold = useMemo(
    () =>
      holds.some(
        (h) => h.status === 'active' && new Date(h.expiresAt).getTime() <= nowMs
      ),
    [holds, nowMs]
  );

  useEffect(() => {
    if (user && hasJustExpiredHold) {
      const t = setTimeout(() => {
        refreshData();
      }, 600);
      return () => clearTimeout(t);
    }
  }, [user, hasJustExpiredHold, refreshData]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearBanner();
    setLoadingAction('auth');
    try {
      const res =
        authMode === 'signup'
          ? await api.signup(authForm)
          : await api.login({ email: authForm.email, password: authForm.password });
      setStoredToken(res.token);
      setUser(res.user);
      setAuthForm({ name: '', email: '', password: '' });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoadingAction(null);
    }
  };

  const handleLogout = () => {
    setStoredToken(null);
    setUser(null);
    setEvents([]);
    setHolds([]);
    setBookings([]);
    clearBanner();
  };

  const handleCreateTrip = async (e: React.FormEvent) => {
    e.preventDefault();
    clearBanner();
    setLoadingAction('create-trip');
    try {
      const departureIso = newTrip.departureTime
        ? new Date(newTrip.departureTime).toISOString()
        : null;
      const res = await api.createEvent({
        name: newTrip.name,
        origin: newTrip.origin,
        destination: newTrip.destination,
        departureTime: departureIso,
        capacity: Number(newTrip.capacity),
      });
      setSuccessMsg(`Created trip "${res.event.name}" with ${res.event.capacity} seats.`);
      setShowCreateModal(false);
      setNewTrip({ name: '', origin: '', destination: '', departureTime: '', capacity: 20 });
      await refreshData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create trip');
    } finally {
      setLoadingAction(null);
    }
  };

  const handlePlaceHold = async (event: EventSummary) => {
    clearBanner();
    const seats = Math.max(1, Math.floor(seatInputs[event.id] ?? 1));
    setLoadingAction(`hold-${event.id}`);
    try {
      const res = await api.createHold(event.id, seats, 120);
      setSuccessMsg(
        `Held ${res.hold.seats} seat(s) on "${event.name}" for 2 minutes. Confirm in My Bookings before the timer expires.`
      );
      await refreshData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to hold seats');
      await refreshData();
    } finally {
      setLoadingAction(null);
    }
  };

  const handleConfirmHold = async (hold: HoldItem) => {
    clearBanner();
    const idemKey = getOrCreateIdempotencyKey(hold.id);
    setLoadingAction(`confirm-${hold.id}`);
    try {
      const res = await api.confirmHold(hold.id, idemKey);
      setSuccessMsg(
        res.replayed
          ? `Idempotent replay: returned existing booking ${res.booking.id.slice(0, 8)}...`
          : `Booking confirmed! Reference: ${res.booking.id.slice(0, 8)}... (${res.booking.seats} seat(s))`
      );
      await refreshData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not confirm hold');
      await refreshData();
    } finally {
      setLoadingAction(null);
    }
  };

  const handleReplayConfirmCheck = async (booking: BookingItem) => {
    clearBanner();
    setLoadingAction(`replay-${booking.id}`);
    try {
      const res = await api.confirmHold(booking.holdId, booking.idempotencyKey);
      setSuccessMsg(
        `Idempotency verified (replayed=${String(res.replayed)}): returned exact same booking ${res.booking.id.slice(0, 8)}... without creating a duplicate.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Idempotency check failed');
    } finally {
      setLoadingAction(null);
    }
  };

  const handleCancelHold = async (holdId: string) => {
    clearBanner();
    setLoadingAction(`cancel-hold-${holdId}`);
    try {
      const res = await api.cancelHold(holdId);
      setSuccessMsg(
        `Hold cancelled — ${res.hold.seats} seat(s) returned to live inventory.`
      );
      await refreshData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not cancel hold');
      await refreshData();
    } finally {
      setLoadingAction(null);
    }
  };

  const handleCancelBooking = async (bookingId: string) => {
    clearBanner();
    setLoadingAction(`cancel-booking-${bookingId}`);
    try {
      const res = await api.cancelBooking(bookingId);
      setSuccessMsg(
        `Booking cancelled — ${res.booking.seats} seat(s) returned to live inventory.`
      );
      await refreshData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not cancel booking');
      await refreshData();
    } finally {
      setLoadingAction(null);
    }
  };

  const activeHolds = holds.filter((h) => h.status === 'active');
  const pastHolds = holds.filter((h) => h.status !== 'active' && h.status !== 'confirmed');
  const confirmedBookings = bookings.filter((b) => b.status === 'confirmed');
  const cancelledBookings = bookings.filter((b) => b.status === 'cancelled');

  if (authChecking) {
    return (
      <div className="container">
        <div className="auth-wrapper card" style={{ textAlign: 'center' }}>
          Loading SwiftShuttle...
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="container">
        <div className="auth-wrapper">
          <div className="auth-header">
            <div className="brand-badge" style={{ margin: '0 auto' }}>
              S
            </div>
            <h1>SwiftShuttle Seat Booking</h1>
            <p>
              Atomic seat holds, 2-minute TTL auto-release, and idempotent booking
              confirmations backed by PostgreSQL locks.
            </p>
          </div>

          <div className="card">
            <div className="segmented">
              <button
                type="button"
                className={authMode === 'login' ? 'active' : ''}
                onClick={() => {
                  setAuthMode('login');
                  clearBanner();
                }}
              >
                Log in
              </button>
              <button
                type="button"
                className={authMode === 'signup' ? 'active' : ''}
                onClick={() => {
                  setAuthMode('signup');
                  clearBanner();
                }}
              >
                Sign up
              </button>
            </div>

            {errorMsg && <div className="alert alert-error">{errorMsg}</div>}

            <form onSubmit={handleAuthSubmit}>
              {authMode === 'signup' && (
                <div className="form-group">
                  <label htmlFor="name">Full Name</label>
                  <input
                    id="name"
                    type="text"
                    required
                    minLength={2}
                    placeholder="Ravi Kumar"
                    value={authForm.name}
                    onChange={(e) =>
                      setAuthForm((f) => ({ ...f, name: e.target.value }))
                    }
                  />
                </div>
              )}

              <div className="form-group">
                <label htmlFor="email">Email Address</label>
                <input
                  id="email"
                  type="email"
                  required
                  placeholder="passenger@example.com"
                  value={authForm.email}
                  onChange={(e) =>
                    setAuthForm((f) => ({ ...f, email: e.target.value }))
                  }
                />
              </div>

              <div className="form-group">
                <label htmlFor="password">Password</label>
                <input
                  id="password"
                  type="password"
                  required
                  minLength={6}
                  placeholder="Minimum 6 characters"
                  value={authForm.password}
                  onChange={(e) =>
                    setAuthForm((f) => ({ ...f, password: e.target.value }))
                  }
                />
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                style={{ width: '100%', marginTop: 6 }}
                disabled={loadingAction === 'auth'}
              >
                {loadingAction === 'auth'
                  ? 'Please wait...'
                  : authMode === 'signup'
                    ? 'Create Account'
                    : 'Log In'}
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <nav className="navbar">
        <div className="brand">
          <div className="brand-badge">S</div>
          <span>SwiftShuttle</span>
        </div>

        <div className="nav-tabs">
          <button
            type="button"
            className={`tab-btn ${tab === 'browse' ? 'active' : ''}`}
            onClick={() => setTab('browse')}
          >
            Browse Trips ({events.length})
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === 'my-bookings' ? 'active' : ''}`}
            onClick={() => setTab('my-bookings')}
          >
            My Bookings ({activeHolds.length + confirmedBookings.length})
          </button>
        </div>

        <div className="nav-user">
          <span className="user-pill">{user.name}</span>
          <button type="button" className="btn btn-ghost" onClick={handleLogout}>
            Sign out
          </button>
        </div>
      </nav>

      <main className="container">
        {errorMsg && (
          <div className="alert alert-error">
            <span>{errorMsg}</span>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setErrorMsg(null)}
            >
              Dismiss
            </button>
          </div>
        )}

        {successMsg && (
          <div className="alert alert-success">
            <span>{successMsg}</span>
            <div style={{ display: 'flex', gap: 8 }}>
              {tab === 'browse' && activeHolds.length > 0 && (
                <button
                  type="button"
                  className="btn btn-success"
                  onClick={() => setTab('my-bookings')}
                >
                  Open My Bookings
                </button>
              )}
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setSuccessMsg(null)}
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {tab === 'browse' && (
          <>
            <div className="page-header">
              <div>
                <h1>Live Bus &amp; Shuttle Routes</h1>
                <p>
                  Hold 1–N seats for 2 minutes. Expired holds return automatically to
                  live inventory.
                </p>
              </div>
              <div className="header-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => refreshData()}
                >
                  Refresh
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setShowCreateModal((s) => !s)}
                >
                  {showCreateModal ? 'Close Form' : '+ Create Trip (Organiser)'}
                </button>
              </div>
            </div>

            {showCreateModal && (
              <div className="card" style={{ marginBottom: 22 }}>
                <h2 style={{ marginTop: 0, fontSize: '1.1rem' }}>
                  Create New Limited-Capacity Bus Trip
                </h2>
                <form onSubmit={handleCreateTrip}>
                  <div className="modal-grid">
                    <div className="form-group">
                      <label htmlFor="trip-name">Trip Name</label>
                      <input
                        id="trip-name"
                        required
                        minLength={2}
                        placeholder="Airport Express #405"
                        value={newTrip.name}
                        onChange={(e) =>
                          setNewTrip((t) => ({ ...t, name: e.target.value }))
                        }
                      />
                    </div>
                    <div className="form-group">
                      <label htmlFor="trip-capacity">Seat Capacity</label>
                      <input
                        id="trip-capacity"
                        type="number"
                        required
                        min={1}
                        max={100000}
                        value={newTrip.capacity}
                        onChange={(e) =>
                          setNewTrip((t) => ({
                            ...t,
                            capacity: Number(e.target.value),
                          }))
                        }
                      />
                    </div>
                    <div className="form-group">
                      <label htmlFor="trip-origin">Origin</label>
                      <input
                        id="trip-origin"
                        required
                        placeholder="Hyderabad Central"
                        value={newTrip.origin}
                        onChange={(e) =>
                          setNewTrip((t) => ({ ...t, origin: e.target.value }))
                        }
                      />
                    </div>
                    <div className="form-group">
                      <label htmlFor="trip-destination">Destination</label>
                      <input
                        id="trip-destination"
                        required
                        placeholder="Bengaluru Majestic"
                        value={newTrip.destination}
                        onChange={(e) =>
                          setNewTrip((t) => ({ ...t, destination: e.target.value }))
                        }
                      />
                    </div>
                  </div>
                  <div className="form-group" style={{ maxWidth: 280 }}>
                    <label htmlFor="trip-departure">Departure Time (Optional)</label>
                    <input
                      id="trip-departure"
                      type="datetime-local"
                      value={newTrip.departureTime}
                      onChange={(e) =>
                        setNewTrip((t) => ({ ...t, departureTime: e.target.value }))
                      }
                    />
                  </div>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={loadingAction === 'create-trip'}
                  >
                    {loadingAction === 'create-trip' ? 'Creating...' : 'Publish Trip'}
                  </button>
                </form>
              </div>
            )}

            <div className="grid">
              {events.map((ev) => {
                const confirmedPct = (ev.confirmedSeats / ev.capacity) * 100;
                const heldPct = (ev.activeHeldSeats / ev.capacity) * 100;
                const badgeClass =
                  ev.availableSeats === 0
                    ? 'badge-full'
                    : ev.availableSeats <= Math.max(2, Math.floor(ev.capacity * 0.2))
                      ? 'badge-low'
                      : 'badge-available';

                const requestedSeats = seatInputs[ev.id] ?? 1;

                return (
                  <div key={ev.id} className="card trip-card">
                    <div className="trip-top">
                      <div>
                        <h3 className="trip-title">{ev.name}</h3>
                        {(ev.origin || ev.destination) && (
                          <div className="route-line">
                            {ev.origin || 'Origin'} &rarr; {ev.destination || 'Destination'}
                          </div>
                        )}
                        <div className="meta-text" style={{ marginTop: 4 }}>
                          {formatDateTime(ev.departureTime)} &bull; By {ev.organizerName}
                        </div>
                      </div>
                      <span className={`badge ${badgeClass}`}>
                        {ev.availableSeats === 0
                          ? 'Sold Out'
                          : `${ev.availableSeats} / ${ev.capacity} left`}
                      </span>
                    </div>

                    <div>
                      <div className="seat-bar" title="Confirmed (green) / Held (amber)">
                        <div
                          className="seat-bar-confirmed"
                          style={{ width: `${confirmedPct}%` }}
                        />
                        <div
                          className="seat-bar-held"
                          style={{ width: `${heldPct}%` }}
                        />
                      </div>
                      <div className="ledger-row" style={{ marginTop: 6 }}>
                        <span>Avail: {ev.availableSeats}</span>
                        <span>Held: {ev.activeHeldSeats}</span>
                        <span>Booked: {ev.confirmedSeats}</span>
                        <span>Cap: {ev.capacity}</span>
                      </div>
                    </div>

                    <div className="hold-form">
                      <input
                        type="number"
                        min={1}
                        max={Math.max(1, ev.availableSeats)}
                        value={requestedSeats}
                        disabled={ev.availableSeats === 0}
                        aria-label={`Seats to hold for ${ev.name}`}
                        onChange={(e) =>
                          setSeatInputs((prev) => ({
                            ...prev,
                            [ev.id]: Number(e.target.value),
                          }))
                        }
                      />
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ flex: 1 }}
                        disabled={
                          ev.availableSeats === 0 ||
                          loadingAction === `hold-${ev.id}`
                        }
                        onClick={() => handlePlaceHold(ev)}
                      >
                        {loadingAction === `hold-${ev.id}`
                          ? 'Holding...'
                          : 'Hold Seats (2m TTL)'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {tab === 'my-bookings' && (
          <>
            <div className="page-header">
              <div>
                <h1>My Holds &amp; Bookings</h1>
                <p>
                  Confirm active holds before their TTL expires, or cancel to release
                  seats immediately.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => refreshData()}
              >
                Sync Now
              </button>
            </div>

            <h2 className="section-title">Active Holds ({activeHolds.length})</h2>
            {activeHolds.length === 0 ? (
              <div className="card meta-text">
                No active holds. Go to Browse Trips to reserve seats.
              </div>
            ) : (
              <div className="item-list">
                {activeHolds.map((hold) => {
                  const { text, secondsLeft } = formatCountdown(
                    hold.expiresAt,
                    nowMs
                  );
                  return (
                    <div key={hold.id} className="card booking-row">
                      <div className="booking-info">
                        <h3>
                          {hold.eventName} &mdash; {hold.seats} seat(s)
                        </h3>
                        <div className="meta-text">
                          {hold.origin && hold.destination
                            ? `${hold.origin} → ${hold.destination} • `
                            : ''}
                          {formatDateTime(hold.departureTime)}
                        </div>
                        <div className="mono" style={{ marginTop: 4 }}>
                          Hold ID: {hold.id}
                        </div>
                      </div>

                      <div className="booking-actions">
                        <span
                          className={`ttl-pill ${secondsLeft <= 20 ? 'urgent' : ''}`}
                        >
                          {secondsLeft === 0 ? 'Expiring...' : `TTL ${text}`}
                        </span>
                        <button
                          type="button"
                          className="btn btn-success"
                          disabled={
                            secondsLeft === 0 ||
                            loadingAction === `confirm-${hold.id}`
                          }
                          onClick={() => handleConfirmHold(hold)}
                        >
                          {loadingAction === `confirm-${hold.id}`
                            ? 'Confirming...'
                            : 'Confirm Booking'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger"
                          disabled={loadingAction === `cancel-hold-${hold.id}`}
                          onClick={() => handleCancelHold(hold.id)}
                        >
                          Cancel Hold
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <h2 className="section-title">
              Confirmed Bookings ({confirmedBookings.length})
            </h2>
            {confirmedBookings.length === 0 ? (
              <div className="card meta-text">No confirmed bookings yet.</div>
            ) : (
              <div className="item-list">
                {confirmedBookings.map((booking) => (
                  <div key={booking.id} className="card booking-row">
                    <div className="booking-info">
                      <h3>
                        {booking.eventName} &mdash; {booking.seats} seat(s){' '}
                        <span className="badge badge-confirmed">Confirmed</span>
                      </h3>
                      <div className="meta-text">
                        {booking.origin && booking.destination
                          ? `${booking.origin} → ${booking.destination} • `
                          : ''}
                        Confirmed {formatDateTime(booking.createdAt)}
                      </div>
                      <div className="mono" style={{ marginTop: 4 }}>
                        Booking: {booking.id} | Idempotency-Key: {booking.idempotencyKey}
                      </div>
                    </div>

                    <div className="booking-actions">
                      <button
                        type="button"
                        className="btn btn-ghost"
                        disabled={loadingAction === `replay-${booking.id}`}
                        onClick={() => handleReplayConfirmCheck(booking)}
                      >
                        Test Idempotent Retry
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger"
                        disabled={loadingAction === `cancel-booking-${booking.id}`}
                        onClick={() => handleCancelBooking(booking.id)}
                      >
                        Cancel Booking
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {(pastHolds.length > 0 || cancelledBookings.length > 0) && (
              <>
                <h2 className="section-title">
                  Expired &amp; Cancelled History (
                  {pastHolds.length + cancelledBookings.length})
                </h2>
                <div className="item-list">
                  {cancelledBookings.map((b) => (
                    <div key={`b-${b.id}`} className="card booking-row">
                      <div className="booking-info">
                        <h3>
                          {b.eventName} &mdash; {b.seats} seat(s) (Booking){' '}
                          <span className="badge badge-cancelled">Cancelled</span>
                        </h3>
                        <div className="meta-text">
                          Cancelled {formatDateTime(b.cancelledAt ?? b.updatedAt)}
                        </div>
                      </div>
                    </div>
                  ))}
                  {pastHolds.map((h) => (
                    <div key={`h-${h.id}`} className="card booking-row">
                      <div className="booking-info">
                        <h3>
                          {h.eventName} &mdash; {h.seats} seat(s) (Hold){' '}
                          <span className={`badge badge-${h.status}`}>{h.status}</span>
                        </h3>
                        <div className="meta-text">
                          Updated {formatDateTime(h.updatedAt)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </main>
    </>
  );
}
