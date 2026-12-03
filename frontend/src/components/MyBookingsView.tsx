import React, { useState } from 'react';
import type { BookingItem, HoldItem } from '../types';
import { formatCountdown, formatDateTime } from '../utils';
import { ClockIcon, RefreshIcon, ShieldCheckIcon } from './Icons';

interface MyBookingsViewProps {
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
  const [confirmCancelBookingId, setConfirmCancelBookingId] = useState<string | null>(
    null
  );
  const [showHistory, setShowHistory] = useState(true);

  const historyCount = pastHolds.length + cancelledBookings.length;

  return (
    <>
      <div className="page-header">
        <div>
          <span className="eyebrow">Reservation Ledger</span>
          <h1>My Holds &amp; Bookings</h1>
          <p>
            Confirm active holds before their 2-minute TTL expires, verify idempotent
            retries, or cancel to return seats immediately.
          </p>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="btn btn-ghost"
            disabled={isRefreshing}
            onClick={onRefresh}
          >
            <RefreshIcon size={15} />
            <span>{isRefreshing ? 'Syncing...' : 'Sync Now'}</span>
          </button>
        </div>
      </div>

      <section aria-labelledby="active-holds-heading">
        <div className="section-header">
          <h2 id="active-holds-heading" className="section-title">
            Active Holds <span className="count-chip">{activeHolds.length}</span>
          </h2>
        </div>

        {activeHolds.length === 0 ? (
          <div className="card empty-state">
            <ClockIcon size={22} />
            <div>
              <strong>No active seat holds</strong>
              <p className="meta-text">
                Select seats on any route in Browse Trips to place a 2-minute hold.
              </p>
            </div>
            <button type="button" className="btn btn-primary" onClick={onBrowseTrips}>
              Browse Trips
            </button>
          </div>
        ) : (
          <div className="item-list">
            {activeHolds.map((hold) => {
              const { text, secondsLeft } = formatCountdown(hold.expiresAt, nowMs);
              const isConfirming = loadingAction === `confirm-${hold.id}`;
              const isCancelling = loadingAction === `cancel-hold-${hold.id}`;

              return (
                <div
                  key={hold.id}
                  className={`card booking-row ${
                    secondsLeft <= 20 ? 'booking-row-urgent' : ''
                  }`}
                >
                  <div className="booking-info">
                    <div className="booking-title-row">
                      <h3>
                        {hold.eventName} &mdash; {hold.seats} seat(s)
                      </h3>
                      <span className="badge badge-active">Active Hold</span>
                    </div>
                    <div className="meta-text">
                      {hold.origin && hold.destination
                        ? `${hold.origin} → ${hold.destination} • `
                        : ''}
                      {formatDateTime(hold.departureTime)}
                    </div>
                    <div className="mono" style={{ marginTop: 6 }}>
                      Hold ID: {hold.id}
                    </div>
                  </div>

                  <div className="booking-actions">
                    <span
                      className={`ttl-pill ${secondsLeft <= 20 ? 'urgent' : ''}`}
                      aria-live="off"
                    >
                      {secondsLeft === 0 ? 'Expiring...' : `TTL ${text}`}
                    </span>
                    <button
                      type="button"
                      className="btn btn-success"
                      disabled={secondsLeft === 0 || isConfirming || isCancelling}
                      onClick={() => onConfirmHold(hold)}
                    >
                      {isConfirming ? 'Confirming...' : 'Confirm Booking'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      disabled={isCancelling || isConfirming}
                      onClick={() => onCancelHold(hold.id)}
                    >
                      {isCancelling ? 'Cancelling...' : 'Cancel Hold'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section aria-labelledby="confirmed-bookings-heading">
        <div className="section-header">
          <h2 id="confirmed-bookings-heading" className="section-title">
            Confirmed Bookings{' '}
            <span className="count-chip">{confirmedBookings.length}</span>
          </h2>
        </div>

        {confirmedBookings.length === 0 ? (
          <div className="card empty-state-compact">
            <ShieldCheckIcon size={18} />
            <span className="meta-text">
              No confirmed bookings yet. Confirm an active hold above to issue a ticket.
            </span>
          </div>
        ) : (
          <div className="item-list">
            {confirmedBookings.map((booking) => {
              const isReplaying = loadingAction === `replay-${booking.id}`;
              const isCancelling = loadingAction === `cancel-booking-${booking.id}`;
              const awaitingConfirm = confirmCancelBookingId === booking.id;

              return (
                <div key={booking.id} className="card booking-row">
                  <div className="booking-info">
                    <div className="booking-title-row">
                      <h3>
                        {booking.eventName} &mdash; {booking.seats} seat(s)
                      </h3>
                      <span className="badge badge-confirmed">Confirmed</span>
                    </div>
                    <div className="meta-text">
                      {booking.origin && booking.destination
                        ? `${booking.origin} → ${booking.destination} • `
                        : ''}
                      Confirmed {formatDateTime(booking.createdAt)}
                    </div>
                    <div className="mono" style={{ marginTop: 6 }}>
                      Booking: {booking.id} | Idempotency-Key: {booking.idempotencyKey}
                    </div>
                  </div>

                  <div className="booking-actions">
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={isReplaying || isCancelling}
                      onClick={() => onReplayConfirmCheck(booking)}
                    >
                      {isReplaying ? 'Verifying...' : 'Test Idempotent Retry'}
                    </button>

                    {!awaitingConfirm ? (
                      <button
                        type="button"
                        className="btn btn-danger"
                        disabled={isCancelling}
                        onClick={() => setConfirmCancelBookingId(booking.id)}
                      >
                        Cancel Booking
                      </button>
                    ) : (
                      <div className="confirm-cancel-group">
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
                          className="btn btn-ghost btn-sm"
                          disabled={isCancelling}
                          onClick={() => setConfirmCancelBookingId(null)}
                        >
                          Keep
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {historyCount > 0 && (
        <section aria-labelledby="history-heading">
          <div className="section-header">
            <h2 id="history-heading" className="section-title">
              Expired &amp; Cancelled History{' '}
              <span className="count-chip">{historyCount}</span>
            </h2>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setShowHistory((s) => !s)}
            >
              {showHistory ? 'Hide History' : 'Show History'}
            </button>
          </div>

          {showHistory && (
            <div className="item-list">
              {cancelledBookings.map((b) => (
                <div key={`b-${b.id}`} className="card booking-row booking-row-muted">
                  <div className="booking-info">
                    <div className="booking-title-row">
                      <h3>
                        {b.eventName} &mdash; {b.seats} seat(s) (Booking)
                      </h3>
                      <span className="badge badge-cancelled">Cancelled</span>
                    </div>
                    <div className="meta-text">
                      {b.origin && b.destination
                        ? `${b.origin} → ${b.destination} • `
                        : ''}
                      Cancelled {formatDateTime(b.cancelledAt ?? b.updatedAt)}
                    </div>
                  </div>
                </div>
              ))}
              {pastHolds.map((h) => (
                <div key={`h-${h.id}`} className="card booking-row booking-row-muted">
                  <div className="booking-info">
                    <div className="booking-title-row">
                      <h3>
                        {h.eventName} &mdash; {h.seats} seat(s) (Hold)
                      </h3>
                      <span className={`badge badge-${h.status}`}>{h.status}</span>
                    </div>
                    <div className="meta-text">
                      {h.origin && h.destination
                        ? `${h.origin} → ${h.destination} • `
                        : ''}
                      Updated {formatDateTime(h.updatedAt)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </>
  );
}
