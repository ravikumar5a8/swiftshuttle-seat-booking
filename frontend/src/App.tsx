import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  api,
  ApiError,
  getServerNowMs,
  getStoredToken,
  setStoredToken,
} from './api';
import { AuthView } from './components/AuthView';
import {
  CreateTripModal,
  type NewTripFormState,
} from './components/CreateTripModal';
import { BusIcon, PlusIcon, RefreshIcon, SearchIcon } from './components/Icons';
import { MyBookingsView } from './components/MyBookingsView';
import { Navbar, type NavTab } from './components/Navbar';
import { OverviewStrip } from './components/OverviewStrip';
import { TripCard } from './components/TripCard';
import { TripDetailsModal } from './components/TripDetailsModal';
import type { BookingItem, EventSummary, HoldItem, User } from './types';
import {
  cleanupResolvedIdempotencyKeys,
  computeFleetMetrics,
  filterEvents,
  getOrCreateIdempotencyKey,
  parseDepartureTimeToIso,
  parseRequestedSeats,
  type TripAvailabilityFilter,
} from './utils';

const INITIAL_NEW_TRIP: NewTripFormState = {
  name: '',
  origin: '',
  destination: '',
  departureTime: '',
  capacity: 20,
};

const AVAILABILITY_FILTERS: ReadonlyArray<{
  id: TripAvailabilityFilter;
  label: string;
}> = [
  { id: 'all', label: 'All Routes' },
  { id: 'available', label: 'Available' },
  { id: 'low', label: 'Low Seats' },
  { id: 'sold-out', label: 'Sold Out' },
];

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [authForm, setAuthForm] = useState({ name: '', email: '', password: '' });

  const [tab, setTab] = useState<NavTab>('browse');
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<EventSummary | null>(null);
  const [holds, setHolds] = useState<HoldItem[]>([]);
  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [seatInputs, setSeatInputs] = useState<Record<string, string>>({});

  const [searchQuery, setSearchQuery] = useState('');
  const [availabilityFilter, setAvailabilityFilter] =
    useState<TripAvailabilityFilter>('all');

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newTrip, setNewTrip] = useState<NewTripFormState>(INITIAL_NEW_TRIP);

  const [initialLoading, setInitialLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [loadingAction, setLoadingAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => getServerNowMs());

  const refreshInFlightRef = useRef(false);

  const clearBanner = useCallback(() => {
    setErrorMsg(null);
    setSuccessMsg(null);
  }, []);

  const refreshData = useCallback(async (options: { manual?: boolean } = {}) => {
    if (!getStoredToken() || refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    setIsRefreshing(true);
    try {
      const [evRes, myRes] = await Promise.all([
        api.listEvents(),
        api.getMyBookings(),
      ]);
      setEvents(evRes.events);
      setSelectedEvent((prev) =>
        prev ? (evRes.events.find((e) => e.id === prev.id) ?? null) : null
      );
      setHolds(myRes.holds);
      setBookings(myRes.bookings);
      cleanupResolvedIdempotencyKeys(myRes.holds);
      setNowMs(getServerNowMs());
      setLastSyncedAt(Date.now());
      setSyncError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setStoredToken(null);
        setUser(null);
      } else {
        const message =
          err instanceof Error ? err.message : 'Unable to sync live inventory';
        setSyncError(message);
        if (options.manual) {
          setErrorMsg(message);
        }
      }
    } finally {
      refreshInFlightRef.current = false;
      setIsRefreshing(false);
      setInitialLoading(false);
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
    setInitialLoading(true);
    refreshData();
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible') {
        refreshData();
      }
    }, 4000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refreshData();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      clearInterval(poll);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [user, refreshData]);

  // 1-second tick for TTL countdowns (using server clock offset)
  useEffect(() => {
    if (!user) return;
    const ticker = setInterval(() => setNowMs(getServerNowMs()), 1000);
    return () => clearInterval(ticker);
  }, [user]);

  // Keep syncing briefly while an active hold reaches 0s locally until server expires it
  const hasJustExpiredHold = useMemo(
    () =>
      holds.some(
        (h) => h.status === 'active' && new Date(h.expiresAt).getTime() <= nowMs
      ),
    [holds, nowMs]
  );

  useEffect(() => {
    if (!user || !hasJustExpiredHold) return;
    const t = setTimeout(() => {
      refreshData();
    }, 650);
    const retryInterval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        refreshData();
      }
    }, 1500);
    return () => {
      clearTimeout(t);
      clearInterval(retryInterval);
    };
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
      setTab('browse');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoadingAction(null);
    }
  };

  const handleLogout = () => {
    setStoredToken(null);
    setUser(null);
    setTab('browse');
    setEvents([]);
    setSelectedEvent(null);
    setHolds([]);
    setBookings([]);
    setSeatInputs({});
    setSearchQuery('');
    setAvailabilityFilter('all');
    setShowCreateModal(false);
    setNewTrip(INITIAL_NEW_TRIP);
    setSyncError(null);
    setLastSyncedAt(null);
    clearBanner();
  };

  const handleTabChange = (nextTab: NavTab) => {
    setTab(nextTab);
    clearBanner();
  };

  const handleCreateTrip = async (e: React.FormEvent) => {
    e.preventDefault();
    clearBanner();
    setLoadingAction('create-trip');
    try {
      const departureIso = parseDepartureTimeToIso(newTrip.departureTime);
      const res = await api.createEvent({
        name: newTrip.name,
        origin: newTrip.origin,
        destination: newTrip.destination,
        departureTime: departureIso,
        capacity: Number(newTrip.capacity),
      });
      setSuccessMsg(
        `Created trip "${res.event.name}" with ${res.event.capacity} seats.`
      );
      setShowCreateModal(false);
      setNewTrip(INITIAL_NEW_TRIP);
      await refreshData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create trip');
    } finally {
      setLoadingAction(null);
    }
  };

  const handleInspectTrip = async (eventId: string) => {
    clearBanner();
    setLoadingAction(`inspect-${eventId}`);
    try {
      const res = await api.getEvent(eventId);
      setSelectedEvent(res.event);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load trip details');
    } finally {
      setLoadingAction(null);
    }
  };

  const handlePlaceHold = async (event: EventSummary) => {
    clearBanner();
    const parsedSeats = parseRequestedSeats(
      seatInputs[event.id] ?? '1',
      event.availableSeats
    );
    if (!parsedSeats.ok) {
      setErrorMsg(parsedSeats.message);
      return;
    }
    const seats = parsedSeats.seats;
    setLoadingAction(`hold-${event.id}`);
    try {
      const res = await api.createHold(event.id, seats, 120);
      setSuccessMsg(
        `Held ${res.hold.seats} seat(s) on "${event.name}" for 2 minutes. Confirm in My Bookings before the timer expires.`
      );
      setSeatInputs((prev) => ({ ...prev, [event.id]: '1' }));
      if (selectedEvent?.id === event.id) {
        const refreshed = await api.getEvent(event.id);
        setSelectedEvent(refreshed.event);
      }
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

  const activeHolds = useMemo(
    () => holds.filter((h) => h.status === 'active'),
    [holds]
  );
  const pastHolds = useMemo(
    () => holds.filter((h) => h.status !== 'active' && h.status !== 'confirmed'),
    [holds]
  );
  const confirmedBookings = useMemo(
    () => bookings.filter((b) => b.status === 'confirmed'),
    [bookings]
  );
  const cancelledBookings = useMemo(
    () => bookings.filter((b) => b.status === 'cancelled'),
    [bookings]
  );

  const metrics = useMemo(
    () => computeFleetMetrics(events, holds, bookings),
    [events, holds, bookings]
  );

  const filteredEvents = useMemo(
    () => filterEvents(events, searchQuery, availabilityFilter),
    [events, searchQuery, availabilityFilter]
  );

  if (authChecking) {
    return (
      <div className="container">
        <div className="auth-checking card" role="status" aria-live="polite">
          <div className="brand-badge">
            <BusIcon size={20} />
          </div>
          <div>
            <strong>Loading SwiftShuttle</strong>
            <p className="meta-text">Verifying your passenger session...</p>
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthView
        authMode={authMode}
        authForm={authForm}
        loading={loadingAction === 'auth'}
        errorMsg={errorMsg}
        onModeChange={(mode) => {
          setAuthMode(mode);
          clearBanner();
        }}
        onFieldChange={(field, value) =>
          setAuthForm((f) => ({ ...f, [field]: value }))
        }
        onSubmit={handleAuthSubmit}
      />
    );
  }

  return (
    <>
      <Navbar
        user={user}
        tab={tab}
        eventsCount={events.length}
        activeItemsCount={activeHolds.length + confirmedBookings.length}
        activeHoldCount={activeHolds.length}
        isRefreshing={isRefreshing}
        lastSyncedAt={lastSyncedAt}
        syncError={syncError}
        onTabChange={handleTabChange}
        onLogout={handleLogout}
      />

      <main className="container">
        {errorMsg && (
          <div className="alert alert-error" role="alert">
            <span>{errorMsg}</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setErrorMsg(null)}
            >
              Dismiss
            </button>
          </div>
        )}

        {successMsg && (
          <div className="alert alert-success" role="status" aria-live="polite">
            <span>{successMsg}</span>
            <div className="alert-actions">
              {tab === 'browse' && activeHolds.length > 0 && (
                <button
                  type="button"
                  className="btn btn-success btn-sm"
                  onClick={() => handleTabChange('my-bookings')}
                >
                  Open My Bookings
                </button>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setSuccessMsg(null)}
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        <OverviewStrip
          metrics={metrics}
          onOpenMyBookings={() => handleTabChange('my-bookings')}
        />

        {tab === 'browse' && (
          <>
            <div className="page-header">
              <div>
                <span className="eyebrow">Real-Time Dispatch</span>
                <h1>Live Bus &amp; Shuttle Routes</h1>
                <p>
                  Place atomic 2-minute seat holds. Unconfirmed holds return
                  automatically to live inventory.
                </p>
              </div>
              <div className="header-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={isRefreshing}
                  onClick={() => refreshData({ manual: true })}
                >
                  <RefreshIcon size={15} />
                  <span>{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setShowCreateModal(true)}
                >
                  <PlusIcon size={16} />
                  <span>Create Trip</span>
                </button>
              </div>
            </div>

            <div className="toolbar" role="region" aria-label="Route search and filters">
              <div className="search-box">
                <SearchIcon size={16} className="search-icon" />
                <input
                  type="search"
                  placeholder="Search routes, origins, destinations, or organizers..."
                  aria-label="Search routes"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              <div className="filter-chips" role="group" aria-label="Availability filter">
                {AVAILABILITY_FILTERS.map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    className={`filter-chip ${
                      availabilityFilter === chip.id ? 'active' : ''
                    }`}
                    aria-pressed={availabilityFilter === chip.id}
                    onClick={() => setAvailabilityFilter(chip.id)}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>

            {initialLoading ? (
              <div className="grid" aria-label="Loading trips">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="card skeleton-card">
                    <div className="skeleton-line skeleton-title" />
                    <div className="skeleton-line skeleton-sub" />
                    <div className="skeleton-line skeleton-bar" />
                    <div className="skeleton-line skeleton-btn" />
                  </div>
                ))}
              </div>
            ) : events.length === 0 ? (
              <div className="card empty-state">
                <BusIcon size={24} />
                <div>
                  <strong>No bus routes published yet</strong>
                  <p className="meta-text">
                    Publish a limited-capacity route to begin testing live seat holds
                    and bookings.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setShowCreateModal(true)}
                >
                  <PlusIcon size={16} />
                  <span>Publish First Trip</span>
                </button>
              </div>
            ) : filteredEvents.length === 0 ? (
              <div className="card empty-state">
                <SearchIcon size={22} />
                <div>
                  <strong>No routes match your filter</strong>
                  <p className="meta-text">
                    Try clearing your search query or switching back to All Routes.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    setSearchQuery('');
                    setAvailabilityFilter('all');
                  }}
                >
                  Reset Filters
                </button>
              </div>
            ) : (
              <div className="grid">
                {filteredEvents.map((ev) => (
                  <TripCard
                    key={ev.id}
                    event={ev}
                    seatInput={seatInputs[ev.id] ?? '1'}
                    holding={loadingAction === `hold-${ev.id}`}
                    inspecting={loadingAction === `inspect-${ev.id}`}
                    onSeatInputChange={(value) =>
                      setSeatInputs((prev) => ({ ...prev, [ev.id]: value }))
                    }
                    onPlaceHold={() => handlePlaceHold(ev)}
                    onInspect={() => handleInspectTrip(ev.id)}
                  />
                ))}
              </div>
            )}
          </>
        )}

        {tab === 'my-bookings' && (
          <MyBookingsView
            activeHolds={activeHolds}
            pastHolds={pastHolds}
            confirmedBookings={confirmedBookings}
            cancelledBookings={cancelledBookings}
            nowMs={nowMs}
            loadingAction={loadingAction}
            isRefreshing={isRefreshing}
            onRefresh={() => refreshData({ manual: true })}
            onBrowseTrips={() => handleTabChange('browse')}
            onConfirmHold={handleConfirmHold}
            onCancelHold={handleCancelHold}
            onReplayConfirmCheck={handleReplayConfirmCheck}
            onCancelBooking={handleCancelBooking}
          />
        )}
      </main>

      <CreateTripModal
        open={showCreateModal}
        trip={newTrip}
        loading={loadingAction === 'create-trip'}
        onChange={setNewTrip}
        onClose={() => setShowCreateModal(false)}
        onSubmit={handleCreateTrip}
      />

      <TripDetailsModal
        event={selectedEvent}
        seatInput={selectedEvent ? (seatInputs[selectedEvent.id] ?? '1') : '1'}
        syncing={
          selectedEvent ? loadingAction === `inspect-${selectedEvent.id}` : false
        }
        holding={
          selectedEvent ? loadingAction === `hold-${selectedEvent.id}` : false
        }
        onSeatInputChange={(value) => {
          if (!selectedEvent) return;
          setSeatInputs((prev) => ({ ...prev, [selectedEvent.id]: value }));
        }}
        onPlaceHold={() => {
          if (selectedEvent) handlePlaceHold(selectedEvent);
        }}
        onSync={() => {
          if (selectedEvent) handleInspectTrip(selectedEvent.id);
        }}
        onClose={() => setSelectedEvent(null)}
      />
    </>
  );
}
