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
import {
  AlertCircleIcon,
  BusIcon,
  CheckCircleIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
} from './components/Icons';
import { MyBookingsView } from './components/MyBookingsView';
import { Navbar, type NavTab } from './components/Navbar';
import { SearchHero } from './components/SearchHero';
import { SeatSelectionModal } from './components/SeatSelectionModal';
import { TripRow } from './components/TripRow';
import type { BookingItem, EventSummary, HoldItem, User } from './types';
import {
  cleanupResolvedIdempotencyKeys,
  filterTrips,
  getOrCreateIdempotencyKey,
  mergeConfirmedBooking,
  parseDepartureTimeToIso,
  rememberSeatLabels,
  sortTrips,
  type TripAvailabilityFilter,
  type TripSortOption,
} from './utils';

const INITIAL_NEW_TRIP: NewTripFormState = {
  name: '',
  origin: '',
  destination: '',
  operatorName: '',
  coachType: 'AC Seater',
  departureTime: '',
  arrivalTime: '',
  priceInr: '',
  capacity: 20,
};

const AVAILABILITY_FILTERS: ReadonlyArray<{
  id: TripAvailabilityFilter;
  label: string;
}> = [
  { id: 'all', label: 'All Buses' },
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

  const [originFilter, setOriginFilter] = useState('');
  const [destinationFilter, setDestinationFilter] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [availabilityFilter, setAvailabilityFilter] =
    useState<TripAvailabilityFilter>('all');
  const [sortBy, setSortBy] = useState<TripSortOption>('newest');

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
  const refreshSeqRef = useRef(0);
  const resultsRef = useRef<HTMLElement | null>(null);

  const clearBanner = useCallback(() => {
    setErrorMsg(null);
    setSuccessMsg(null);
  }, []);

  const refreshData = useCallback(
    async (options: { manual?: boolean; force?: boolean } = {}) => {
      if (!getStoredToken()) return;
      const shouldForce = Boolean(options.force || options.manual);
      if (refreshInFlightRef.current && !shouldForce) return;

      const seq = ++refreshSeqRef.current;
      refreshInFlightRef.current = true;
      setIsRefreshing(true);
      try {
        const [evRes, myRes] = await Promise.all([
          api.listEvents(),
          api.getMyBookings(),
        ]);
        // Ignore stale responses if a newer forced refresh has already started.
        if (seq !== refreshSeqRef.current) return;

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
        if (seq !== refreshSeqRef.current) return;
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
        if (seq === refreshSeqRef.current) {
          refreshInFlightRef.current = false;
          setIsRefreshing(false);
          setInitialLoading(false);
        }
      }
    },
    []
  );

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

  // Keep syncing while any active hold reaches 0s locally until server flips it to expired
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
    setOriginFilter('');
    setDestinationFilter('');
    setDateFilter('');
    setAvailabilityFilter('all');
    setSortBy('newest');
    setShowCreateModal(false);
    setNewTrip(INITIAL_NEW_TRIP);
    setSyncError(null);
    setLastSyncedAt(null);
    clearBanner();
  };

  const handleTabChange = (nextTab: NavTab) => {
    setTab(nextTab);
    clearBanner();
    if (nextTab === 'my-bookings') {
      void refreshData({ force: true });
    }
  };

  const handleCreateTrip = async (e: React.FormEvent) => {
    e.preventDefault();
    clearBanner();
    setLoadingAction('create-trip');
    try {
      const departureIso = parseDepartureTimeToIso(newTrip.departureTime);
      const arrivalIso = parseDepartureTimeToIso(newTrip.arrivalTime);
      const parsedPrice = newTrip.priceInr.trim()
        ? Number(newTrip.priceInr.trim())
        : 0;
      if (!Number.isInteger(parsedPrice) || parsedPrice < 0) {
        throw new Error('Ticket price must be a whole non-negative amount');
      }
      const res = await api.createEvent({
        name: newTrip.name,
        origin: newTrip.origin,
        destination: newTrip.destination,
        operatorName: newTrip.operatorName,
        coachType: newTrip.coachType,
        departureTime: departureIso,
        arrivalTime: arrivalIso,
        priceInr: parsedPrice,
        capacity: Number(newTrip.capacity),
      });
      setSuccessMsg(
        `Published route "${res.event.name}" with ${res.event.capacity} coach seats.`
      );
      setShowCreateModal(false);
      setNewTrip(INITIAL_NEW_TRIP);
      setTab('browse');
      await refreshData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create trip');
    } finally {
      setLoadingAction(null);
    }
  };

  const handleOpenSeatModal = async (eventId: string) => {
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

  const handlePlaceHoldFromModal = async (
    event: EventSummary,
    seats: number,
    seatLabels: string[]
  ): Promise<boolean> => {
    clearBanner();
    setLoadingAction(`hold-${event.id}`);
    try {
      const res = await api.createHold(event.id, seats, 120);
      if (seatLabels.length > 0) {
        rememberSeatLabels(res.hold.id, seatLabels);
      }
      setSuccessMsg(
        `Held ${res.hold.seats} seat(s) on "${event.name}" for 2 minutes. Confirm below or in My Bookings before the timer expires.`
      );
      const refreshed = await api.getEvent(event.id);
      setSelectedEvent(refreshed.event);
      await refreshData({ force: true });
      return true;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to hold seats');
      await refreshData({ force: true });
      return false;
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
      const merged = mergeConfirmedBooking(holds, bookings, events, res);
      setHolds(merged.holds);
      setBookings(merged.bookings);
      setSuccessMsg(
        res.replayed
          ? `Idempotent replay: returned existing booking ${res.booking.id.slice(0, 8)}...`
          : `Booking confirmed! Reference: ${res.booking.id.slice(0, 8)}... (${res.booking.seats} seat(s))`
      );
      await refreshData({ force: true });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not confirm hold');
      await refreshData({ force: true });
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
        `Hold released — ${res.hold.seats} seat(s) returned to live inventory.`
      );
      await refreshData({ force: true });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not cancel hold');
      await refreshData({ force: true });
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
      await refreshData({ force: true });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not cancel booking');
      await refreshData({ force: true });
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

  const originSuggestions = useMemo(
    () => Array.from(new Set(events.map((e) => e.origin).filter(Boolean))).sort(),
    [events]
  );
  const destinationSuggestions = useMemo(
    () =>
      Array.from(new Set(events.map((e) => e.destination).filter(Boolean))).sort(),
    [events]
  );

  const activeHoldSeatsByEvent = useMemo(() => {
    const map = new Map<string, number>();
    for (const h of activeHolds) {
      map.set(h.eventId, (map.get(h.eventId) ?? 0) + h.seats);
    }
    return map;
  }, [activeHolds]);

  const hasActiveFilters = Boolean(
    originFilter.trim() ||
      destinationFilter.trim() ||
      dateFilter.trim() ||
      availabilityFilter !== 'all'
  );

  const visibleTrips = useMemo(() => {
    const filtered = filterTrips(events, {
      origin: originFilter,
      destination: destinationFilter,
      departureDate: dateFilter,
      availability: availabilityFilter,
    });
    return sortTrips(filtered, sortBy);
  }, [events, originFilter, destinationFilter, dateFilter, availabilityFilter, sortBy]);

  const selectedEventActiveHolds = useMemo(() => {
    if (!selectedEvent) return [];
    return activeHolds.filter((h) => h.eventId === selectedEvent.id);
  }, [activeHolds, selectedEvent]);

  const clearAllFilters = () => {
    setOriginFilter('');
    setDestinationFilter('');
    setDateFilter('');
    setAvailabilityFilter('all');
  };

  if (authChecking) {
    return (
      <div className="auth-checking-shell">
        <div className="auth-checking-box" role="status" aria-live="polite">
          <div className="brand-mark-box brand-mark-box-navy">
            <BusIcon size={20} />
          </div>
          <div>
            <strong>SwiftShuttle</strong>
            <p>Checking your passenger session...</p>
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
    <div className="app-shell">
      <Navbar
        user={user}
        tab={tab}
        activeItemsCount={activeHolds.length + confirmedBookings.length}
        activeHoldCount={activeHolds.length}
        isRefreshing={isRefreshing}
        lastSyncedAt={lastSyncedAt}
        syncError={syncError}
        onTabChange={handleTabChange}
        onOpenCreateTrip={() => setShowCreateModal(true)}
        onLogout={handleLogout}
      />

      {tab === 'browse' && (
        <SearchHero
          origin={originFilter}
          destination={destinationFilter}
          departureDate={dateFilter}
          originSuggestions={originSuggestions}
          destinationSuggestions={destinationSuggestions}
          hasActiveFilters={hasActiveFilters}
          onOriginChange={setOriginFilter}
          onDestinationChange={setDestinationFilter}
          onDepartureDateChange={setDateFilter}
          onSwapLocations={() => {
            setOriginFilter(destinationFilter);
            setDestinationFilter(originFilter);
          }}
          onSearchSubmit={(e) => {
            e.preventDefault();
            resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
          onClearFilters={clearAllFilters}
        />
      )}

      <main className="main-container">
        {!selectedEvent && errorMsg && (
          <div className="banner banner-error" role="alert">
            <div className="banner-msg">
              <AlertCircleIcon size={17} />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              className="btn btn-text btn-sm"
              onClick={() => setErrorMsg(null)}
            >
              Dismiss
            </button>
          </div>
        )}

        {!selectedEvent && successMsg && (
          <div className="banner banner-success" role="status" aria-live="polite">
            <div className="banner-msg">
              <CheckCircleIcon size={17} />
              <span>{successMsg}</span>
            </div>
            <div className="banner-actions">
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
                className="btn btn-text btn-sm"
                onClick={() => setSuccessMsg(null)}
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {tab === 'browse' && (
          <section
            ref={resultsRef}
            id="trip-results"
            className="results-section"
            aria-label="Available bus trips"
          >
            <div className="results-toolbar">
              <div className="results-heading">
                <h2>
                  {initialLoading
                    ? 'Loading departures...'
                    : `${visibleTrips.length} bus ${
                        visibleTrips.length === 1 ? 'route' : 'routes'
                      } available`}
                </h2>
                <div className="filter-pills" role="group" aria-label="Availability filter">
                  {AVAILABILITY_FILTERS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      className={`filter-pill ${
                        availabilityFilter === f.id ? 'active' : ''
                      }`}
                      aria-pressed={availabilityFilter === f.id}
                      onClick={() => setAvailabilityFilter(f.id)}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="results-controls">
                <label htmlFor="sort-trips" className="sr-only">
                  Sort routes
                </label>
                <select
                  id="sort-trips"
                  className="sort-select"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as TripSortOption)}
                >
                  <option value="newest">Sort: Recently Added</option>
                  <option value="departure">Sort: Earliest Departure</option>
                  <option value="availability">Sort: Most Seats Available</option>
                </select>

                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={isRefreshing}
                  onClick={() => refreshData({ manual: true })}
                >
                  <RefreshIcon size={14} />
                  <span>{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
                </button>
              </div>
            </div>

            <div className="demo-disclaimer-bar">
              Sample intercity routes, coach types, schedules, and fares shown below
              are illustrative services for seat-booking demonstration.
            </div>

            {initialLoading ? (
              <div className="trip-list" aria-label="Loading trip listings">
                {[1, 2, 3].map((idx) => (
                  <div key={idx} className="trip-row trip-row-skeleton">
                    <div className="skeleton-block skeleton-w-40" />
                    <div className="skeleton-block skeleton-w-60" />
                    <div className="skeleton-block skeleton-w-25" />
                  </div>
                ))}
              </div>
            ) : events.length === 0 ? (
              <div className="empty-panel">
                <div className="empty-icon-circle">
                  <BusIcon size={24} />
                </div>
                <h2>No bus routes scheduled yet</h2>
                <p>
                  Publish a new intercity bus or shuttle route to open real-time seat
                  reservations.
                </p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setShowCreateModal(true)}
                >
                  <PlusIcon size={16} />
                  <span>Publish First Trip</span>
                </button>
              </div>
            ) : visibleTrips.length === 0 ? (
              <div className="empty-panel">
                <div className="empty-icon-circle">
                  <SearchIcon size={24} />
                </div>
                <h2>No buses match your search</h2>
                <p>
                  Try clearing your origin, destination, or departure date filter to see
                  all active SwiftShuttle routes.
                </p>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={clearAllFilters}
                >
                  Clear All Filters
                </button>
              </div>
            ) : (
              <div className="trip-list">
                {visibleTrips.map((ev) => (
                  <TripRow
                    key={ev.id}
                    event={ev}
                    userActiveHoldSeats={activeHoldSeatsByEvent.get(ev.id) ?? 0}
                    loading={loadingAction === `inspect-${ev.id}`}
                    onSelectSeats={() => handleOpenSeatModal(ev.id)}
                  />
                ))}
              </div>
            )}
          </section>
        )}

        {tab === 'my-bookings' && (
          <MyBookingsView
            userEmail={user.email}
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

      <footer className="site-footer">
        <div className="site-footer-inner">
          <span>
            SwiftShuttle Intercity Coach Reservations · Illustrative sample schedules
            &amp; fares
          </span>
          <span>Atomic PostgreSQL row locks · 2-minute hold protection</span>
        </div>
      </footer>

      <CreateTripModal
        open={showCreateModal}
        trip={newTrip}
        loading={loadingAction === 'create-trip'}
        onChange={setNewTrip}
        onClose={() => setShowCreateModal(false)}
        onSubmit={handleCreateTrip}
      />

      <SeatSelectionModal
        event={selectedEvent}
        activeTripHolds={selectedEventActiveHolds}
        nowMs={nowMs}
        syncing={
          selectedEvent ? loadingAction === `inspect-${selectedEvent.id}` : false
        }
        holding={
          selectedEvent ? loadingAction === `hold-${selectedEvent.id}` : false
        }
        loadingAction={loadingAction}
        modalError={errorMsg}
        modalSuccess={successMsg}
        onSync={() => {
          if (selectedEvent) handleOpenSeatModal(selectedEvent.id);
        }}
        onPlaceHold={(seats, labels) =>
          selectedEvent
            ? handlePlaceHoldFromModal(selectedEvent, seats, labels)
            : Promise.resolve(false)
        }
        onConfirmHold={handleConfirmHold}
        onCancelHold={handleCancelHold}
        onOpenMyBookings={() => {
          setSelectedEvent(null);
          handleTabChange('my-bookings');
        }}
        onClose={() => {
          setSelectedEvent(null);
          clearBanner();
        }}
      />
    </div>
  );
}
