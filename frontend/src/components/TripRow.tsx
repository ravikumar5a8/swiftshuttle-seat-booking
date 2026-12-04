import React from 'react';
import type { EventSummary } from '../types';
import {
  formatDateOnly,
  formatDuration,
  formatFareInr,
  formatTimeOnly,
  getTripAvailabilityState,
} from '../utils';
import { ArrowRightIcon, BusIcon, ClockIcon } from './Icons';

interface TripRowProps {
  event: EventSummary;
  userActiveHoldSeats: number;
  loading: boolean;
  onSelectSeats: () => void;
}

export function TripRow({
  event,
  userActiveHoldSeats,
  loading,
  onSelectSeats,
}: TripRowProps) {
  const availabilityState = getTripAvailabilityState(event);
  const badgeClass =
    availabilityState === 'sold-out'
      ? 'status-pill status-pill-soldout'
      : availabilityState === 'low'
        ? 'status-pill status-pill-low'
        : 'status-pill status-pill-available';

  const confirmedPct = Math.min(100, (event.confirmedSeats / event.capacity) * 100);
  const heldPct = Math.min(
    100 - confirmedPct,
    (event.activeHeldSeats / event.capacity) * 100
  );
  const durationLabel = formatDuration(event.departureTime, event.arrivalTime);
  const formattedFare = formatFareInr(event.priceInr);

  return (
    <article className="trip-row" aria-label={`Bus trip ${event.name}`}>
      <div className="trip-col-operator">
        <div className="trip-operator-head">
          <div className="trip-bus-icon" aria-hidden="true">
            <BusIcon size={18} />
          </div>
          <div>
            <h3 className="trip-row-title">{event.name}</h3>
            <p className="trip-operator-name">Operated by {event.organizerName}</p>
          </div>
        </div>

        <div className="trip-tags">
          <span className="meta-tag meta-tag-coach">
            {event.coachType || 'AC Seater'}
          </span>
          <span className="meta-tag">
            <ClockIcon size={12} /> 2-min hold lock
          </span>
          {userActiveHoldSeats > 0 && (
            <span className="meta-tag meta-tag-hold">
              You hold {userActiveHoldSeats} seat(s)
            </span>
          )}
        </div>
      </div>

      <div className="trip-col-journey">
        <div className="journey-endpoint">
          <strong className="journey-time">
            {formatTimeOnly(event.departureTime)}
          </strong>
          <span className="journey-place">{event.origin || 'Origin Terminal'}</span>
          <span className="journey-date">{formatDateOnly(event.departureTime)}</span>
        </div>

        <div className="journey-connector">
          <div className="connector-track" aria-hidden="true">
            <span className="connector-dot" />
            <span className="connector-line" />
            <ArrowRightIcon size={14} className="connector-arrow" />
          </div>
          {durationLabel && (
            <span className="journey-duration">{durationLabel}</span>
          )}
        </div>

        <div className="journey-endpoint journey-endpoint-dest">
          <strong className="journey-time">
            {event.arrivalTime ? formatTimeOnly(event.arrivalTime) : 'Direct'}
          </strong>
          <span className="journey-place">
            {event.destination || 'Destination Hub'}
          </span>
          <span className="journey-date">
            {event.arrivalTime
              ? formatDateOnly(event.arrivalTime)
              : 'Limited-capacity coach'}
          </span>
        </div>
      </div>

      <div className="trip-col-seats">
        <div className="seat-availability-head">
          <span className={badgeClass}>
            {event.availableSeats === 0
              ? 'Sold Out'
              : availabilityState === 'low'
                ? `Only ${event.availableSeats} left`
                : `${event.availableSeats} seats available`}
          </span>
          <span className="seat-cap-label">of {event.capacity}</span>
        </div>

        <div
          className="seat-meter"
          role="progressbar"
          aria-label={`Seat occupancy for ${event.name}: ${event.confirmedSeats} booked, ${event.activeHeldSeats} held, ${event.availableSeats} available out of ${event.capacity}`}
          aria-valuenow={event.confirmedSeats + event.activeHeldSeats}
          aria-valuemin={0}
          aria-valuemax={event.capacity}
        >
          <div className="seat-meter-booked" style={{ width: `${confirmedPct}%` }} />
          <div className="seat-meter-held" style={{ width: `${heldPct}%` }} />
        </div>

        <div className="seat-breakdown">
          <span>{event.confirmedSeats} total booked</span>
          <span>•</span>
          <span>{event.activeHeldSeats} held</span>
        </div>
      </div>

      <div className="trip-col-action">
        {formattedFare ? (
          <div className="trip-fare-block">
            <strong className="trip-fare-amount">{formattedFare}</strong>
            <span className="trip-fare-label">per seat (sample fare)</span>
          </div>
        ) : (
          <div className="trip-fare-block">
            <span className="trip-fare-label">Fare on request</span>
          </div>
        )}

        <button
          type="button"
          className={`btn ${
            event.availableSeats === 0 && userActiveHoldSeats === 0
              ? 'btn-outline'
              : 'btn-primary'
          } trip-select-btn`}
          disabled={loading}
          onClick={onSelectSeats}
        >
          {loading
            ? 'Loading...'
            : event.availableSeats === 0
              ? 'View Ledger'
              : userActiveHoldSeats > 0
                ? 'Manage Hold / Seats'
                : 'Select Seats'}
        </button>
      </div>
    </article>
  );
}
