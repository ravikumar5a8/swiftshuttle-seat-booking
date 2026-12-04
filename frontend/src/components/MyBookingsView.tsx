import React, { useState } from 'react';
import type { BookingItem, HoldItem } from '../types';
import {
  formatCountdown,
  formatDateTime,
  getRememberedSeatLabels,
} from '../utils';
import {
  ArrowRightIcon,
  BusIcon,
  ClockIcon,
  RefreshIcon,
  ShieldCheckIcon,
  TicketIcon,
} from './Icons';

type BookingsSubFilter = 'all' | 'holds' | 'confirmed' | 'history';

interface MyBookingsViewProps {
  userEmail: string;
  activeHolds: HoldItem[];
  pastHolds: HoldItem[];
  confirmedBookings: BookingItem[];
  cancelledBookings: BookingItem[];
  nowMs: number;
  loadingAction: string | null;
  isRefreshing: boolean;
  onRefresh: () => void;
  onBrowseTrips: () => void;
  onConfirmHold: (hold: HoldItem) => void;
  onCancelHold: (holdId: string) => void;
  onReplayConfirmCheck: (booking: BookingItem) => void;
  onCancelBooking: (bookingId: string) => void;
}

export function MyBookingsView({
  userEmail,
  activeHolds,
  pastHolds,
  confirmedBookings,
  cancelledBookings,
  nowMs,
  loadingAction,
  isRefreshing,
  onRefresh,
  onBrowseTrips,
  onConfirmHold,
  onCancelHold,
  onReplayConfirmCheck,
  onCancelBooking,
}: MyBookingsViewProps) {
  const [filter, setFilter] = useState<BookingsSubFilter>('all');
  const [confirmCancelBookingId, setConfirmCancelBookingId] = useState<string | null>(
    null
  );

  const historyCount = pastHolds.length + cancelledBookings.length;
  const totalAny = activeHolds.length + confirmedBookings.length + historyCount;

  const showHolds = filter === 'all' || filter === 'holds';
  const showConfirmed = filter === 'all' || filter === 'confirmed';
  const showHistory = filter === 'all' || filter === 'history';

  return (
    <div className="bookings-page">
      <div className="bookings-header">
        <div>
          <h1>My Bookings</h1>
          <p>
            Reservations for <strong>{userEmail}</strong>. Confirm pending holds
            before expiration or cancel confirmed tickets. Trip totals on Home include
            bookings across all passengers.
          </p>
        </div>

        <div className="bookings-header-actions">
          <button
            type="button"
            className="btn btn-outline"
            disabled={isRefreshing}
            onClick={onRefresh}
          >
            <RefreshIcon size={15} />
            <span>{isRefreshing ? 'Syncing...' : 'Sync Now'}</span>
          </button>
          <button type="button" className="btn btn-primary" onClick={onBrowseTrips}>
            Book Another Trip
          </button>
        </div>
      </div>

      <div className="subfilter-bar" role="tablist" aria-label="Filter bookings">
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'all'}
          className={`subfilter-btn ${filter === 'all' ? 'active' : ''}`}
          onClick={() => setFilter('all')}
        >
          All ({totalAny})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'holds'}
          className={`subfilter-btn ${filter === 'holds' ? 'active' : ''}`}
          onClick={() => setFilter('holds')}
        >
          Active Holds ({activeHolds.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'confirmed'}
          className={`subfilter-btn ${filter === 'confirmed' ? 'active' : ''}`}
          onClick={() => setFilter('confirmed')}
        >
          Confirmed ({confirmedBookings.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'history'}
          className={`subfilter-btn ${filter === 'history' ? 'active' : ''}`}
          onClick={() => setFilter('history')}
        >
          History ({historyCount})
        </button>
      </div>

      {totalAny === 0 ? (
        <div className="empty-panel">
          <div className="empty-icon-circle">
            <TicketIcon size={24} />
          </div>
          <h2>No bookings or holds yet</h2>
          <p>
            Search for an intercity bus or shuttle route on the Home page to select
            seats and place a hold.
          </p>
          <button type="button" className="btn btn-primary" onClick={onBrowseTrips}>
            Browse Available Trips
          </button>
        </div>
      ) : (
        <div className="bookings-sections">
          {showHolds && (
            <section className="bookings-section" aria-labelledby="active-holds-heading">
              <div className="section-title-row">
                <h2 id="active-holds-heading">Active Seat Holds</h2>
                <span className="section-count">{activeHolds.length}</span>
              </div>

              {activeHolds.length === 0 ? (
                <div className="empty-inline">
                  <ClockIcon size={16} />
                  <span>No active holds right now.</span>
                </div>
              ) : (
                <div className="itinerary-list">
                  {activeHolds.map((hold) => {
                    const { text, secondsLeft } = formatCountdown(
                      hold.expiresAt,
                      nowMs
                    );
                    const rememberedSeats = getRememberedSeatLabels(hold.id);
                    const isConfirming = loadingAction === `confirm-${hold.id}`;
                    const isCancelling = loadingAction === `cancel-hold-${hold.id}`;

                    return (
                      <article
                        key={hold.id}
                        className={`itinerary-card itinerary-card-hold ${
                          secondsLeft <= 20 ? 'itinerary-card-urgent' : ''
                        }`}
                      >
                        <div className="itinerary-main">
                          <div className="itinerary-top">
                            <div className="itinerary-title-group">
                              <div className="trip-bus-icon" aria-hidden="true">
                                <BusIcon size={17} />
                              </div>
                              <div>
                                <h3>{hold.eventName}</h3>
                                <div className="itinerary-route">
                                  <span>{hold.origin || 'Origin Terminal'}</span>
                                  <ArrowRightIcon size={13} />
                                  <span>{hold.destination || 'Destination Hub'}</span>
                                </div>
                              </div>
                            </div>

                            <span
                              className={`countdown-badge ${
                                secondsLeft <= 20 ? 'countdown-badge-urgent' : ''
                              }`}
                            >
                              {secondsLeft === 0
                                ? 'Expiring...'
                                : `Hold expires in ${text}`}
                            </span>
                          </div>

                          <dl className="itinerary-meta-grid">
                            <div>
                              <dt>Departure</dt>
                              <dd>{formatDateTime(hold.departureTime)}</dd>
                            </div>
                            <div>
                              <dt>Seats</dt>
                              <dd>
                                {hold.seats} seat(s)
                                {rememberedSeats.length > 0
                                  ? ` (${rememberedSeats.join(', ')})`
                                  : ''}
                              </dd>
                            </div>
                            <div>
                              <dt>Status</dt>
                              <dd>
                                <span className="status-pill status-pill-low">
                                  Awaiting confirmation
                                </span>
                              </dd>
                            </div>
                            <div>
                              <dt>Hold Reference</dt>
                              <dd className="mono-small">{hold.id}</dd>
                            </div>
                          </dl>
                        </div>

                        <div className="itinerary-actions">
                          <button
                            type="button"
                            className="btn btn-success"
                            disabled={secondsLeft === 0 || isConfirming || isCancelling}
                            onClick={() => onConfirmHold(hold)}
                          >
                            <ShieldCheckIcon size={16} />
                            <span>
                              {isConfirming ? 'Confirming...' : 'Confirm Booking'}
                            </span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline-danger"
                            disabled={isCancelling || isConfirming}
                            onClick={() => onCancelHold(hold.id)}
                          >
                            {isCancelling ? 'Cancelling...' : 'Cancel Hold'}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {showConfirmed && (
            <section
              className="bookings-section"
              aria-labelledby="confirmed-bookings-heading"
            >
              <div className="section-title-row">
                <h2 id="confirmed-bookings-heading">Confirmed Bookings</h2>
                <span className="section-count">{confirmedBookings.length}</span>
              </div>

              {confirmedBookings.length === 0 ? (
                <div className="empty-inline">
                  <TicketIcon size={16} />
                  <span>
                    No confirmed bookings yet. Confirm an active hold above to issue a
                    ticket.
                  </span>
                </div>
              ) : (
                <div className="itinerary-list">
                  {confirmedBookings.map((booking) => {
                    const rememberedSeats = getRememberedSeatLabels(booking.holdId);
                    const isReplaying = loadingAction === `replay-${booking.id}`;
                    const isCancelling =
                      loadingAction === `cancel-booking-${booking.id}`;
                    const awaitingConfirm = confirmCancelBookingId === booking.id;

                    return (
                      <article key={booking.id} className="itinerary-card">
                        <div className="itinerary-main">
                          <div className="itinerary-top">
                            <div className="itinerary-title-group">
                              <div className="trip-bus-icon" aria-hidden="true">
                                <TicketIcon size={17} />
                              </div>
                              <div>
                                <h3>{booking.eventName}</h3>
                                <div className="itinerary-route">
                                  <span>{booking.origin || 'Origin Terminal'}</span>
                                  <ArrowRightIcon size={13} />
                                  <span>
                                    {booking.destination || 'Destination Hub'}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <span className="status-pill status-pill-available">
                              Confirmed
                            </span>
                          </div>

                          <dl className="itinerary-meta-grid">
                            <div>
                              <dt>Departure</dt>
                              <dd>{formatDateTime(booking.departureTime)}</dd>
                            </div>
                            <div>
                              <dt>Seats</dt>
                              <dd>
                                {booking.seats} seat(s)
                                {rememberedSeats.length > 0
                                  ? ` (${rememberedSeats.join(', ')})`
                                  : ''}
                              </dd>
                            </div>
                            <div>
                              <dt>Booking Reference</dt>
                              <dd className="mono-small">{booking.id}</dd>
                            </div>
                            <div>
                              <dt>Idempotency Key</dt>
                              <dd className="mono-small">{booking.idempotencyKey}</dd>
                            </div>
                          </dl>
                        </div>

                        <div className="itinerary-actions">
                          <button
                            type="button"
                            className="btn btn-outline"
                            disabled={isReplaying || isCancelling}
                            onClick={() => onReplayConfirmCheck(booking)}
                          >
                            {isReplaying ? 'Verifying...' : 'Test Idempotent Retry'}
                          </button>

                          {!awaitingConfirm ? (
                            <button
                              type="button"
                              className="btn btn-outline-danger"
                              disabled={isCancelling}
                              onClick={() => setConfirmCancelBookingId(booking.id)}
                            >
                              Cancel Booking
                            </button>
                          ) : (
                            <div className="inline-confirm-group">
                              <button
                                type="button"
                                className="btn btn-danger"
                                disabled={isCancelling}
                                onClick={() => {
                                  setConfirmCancelBookingId(null);
                                  onCancelBooking(booking.id);
                                }}
                              >
                                {isCancelling ? 'Cancelling...' : 'Confirm Cancel'}
                              </button>
                              <button
                                type="button"
                                className="btn btn-outline btn-sm"
                                disabled={isCancelling}
                                onClick={() => setConfirmCancelBookingId(null)}
                              >
                                Keep
                              </button>
                            </div>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {showHistory && historyCount > 0 && (
            <section className="bookings-section" aria-labelledby="history-heading">
              <div className="section-title-row">
                <h2 id="history-heading">Past &amp; Cancelled History</h2>
                <span className="section-count">{historyCount}</span>
              </div>

              <div className="itinerary-list">
                {cancelledBookings.map((b) => (
                  <article
                    key={`b-${b.id}`}
                    className="itinerary-card itinerary-card-muted"
                  >
                    <div className="itinerary-main">
                      <div className="itinerary-top">
                        <div>
                          <h3>{b.eventName}</h3>
                          <div className="itinerary-route">
                            <span>{b.origin || 'Origin'}</span>
                            <ArrowRightIcon size={13} />
                            <span>{b.destination || 'Destination'}</span>
                          </div>
                        </div>
                        <span className="status-pill status-pill-muted">
                          Booking Cancelled
                        </span>
                      </div>

                      <dl className="itinerary-meta-grid">
                        <div>
                          <dt>Seats</dt>
                          <dd>{b.seats} seat(s)</dd>
                        </div>
                        <div>
                          <dt>Cancelled</dt>
                          <dd>{formatDateTime(b.cancelledAt ?? b.updatedAt)}</dd>
                        </div>
                        <div>
                          <dt>Booking Reference</dt>
                          <dd className="mono-small">{b.id}</dd>
                        </div>
                      </dl>
                    </div>
                  </article>
                ))}

                {pastHolds.map((h) => (
                  <article
                    key={`h-${h.id}`}
                    className="itinerary-card itinerary-card-muted"
                  >
                    <div className="itinerary-main">
                      <div className="itinerary-top">
                        <div>
                          <h3>{h.eventName}</h3>
                          <div className="itinerary-route">
                            <span>{h.origin || 'Origin'}</span>
                            <ArrowRightIcon size={13} />
                            <span>{h.destination || 'Destination'}</span>
                          </div>
                        </div>
                        <span className="status-pill status-pill-muted">
                          Hold {h.status}
                        </span>
                      </div>

                      <dl className="itinerary-meta-grid">
                        <div>
                          <dt>Seats</dt>
                          <dd>{h.seats} seat(s)</dd>
                        </div>
                        <div>
                          <dt>Updated</dt>
                          <dd>{formatDateTime(h.updatedAt)}</dd>
                        </div>
                        <div>
                          <dt>Hold Reference</dt>
                          <dd className="mono-small">{h.id}</dd>
                        </div>
                      </dl>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
