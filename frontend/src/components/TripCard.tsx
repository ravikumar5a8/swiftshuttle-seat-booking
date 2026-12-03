import React from 'react';
import type { EventSummary } from '../types';
import { formatDateTime, getTripAvailabilityState } from '../utils';
import { ArrowRightIcon, ClockIcon, InfoIcon } from './Icons';

interface TripCardProps {
  event: EventSummary;
  seatInput: string;
  holding: boolean;
  inspecting: boolean;
  onSeatInputChange: (value: string) => void;
  onPlaceHold: () => void;
  onInspect: () => void;
}

export function TripCard({
  event,
  seatInput,
  holding,
  inspecting,
  onSeatInputChange,
  onPlaceHold,
  onInspect,
}: TripCardProps) {
  const availabilityState = getTripAvailabilityState(event);
  const badgeClass =
    availabilityState === 'sold-out'
      ? 'badge-full'
      : availabilityState === 'low'
        ? 'badge-low'
        : 'badge-available';

  const confirmedPct = Math.min(100, (event.confirmedSeats / event.capacity) * 100);
  const heldPct = Math.min(
    100 - confirmedPct,
    (event.activeHeldSeats / event.capacity) * 100
  );
  const occupiedPct = Math.round(
    ((event.confirmedSeats + event.activeHeldSeats) / event.capacity) * 100
  );

  const numericSeat = Number(seatInput);
  const canStepDown =
    event.availableSeats > 0 && Number.isInteger(numericSeat) && numericSeat > 1;
  const canStepUp =
    event.availableSeats > 0 &&
    Number.isInteger(numericSeat) &&
    numericSeat < event.availableSeats;

  const stepSeats = (delta: number) => {
    const base = Number.isInteger(numericSeat) && numericSeat >= 1 ? numericSeat : 1;
    const next = Math.max(1, Math.min(event.availableSeats, base + delta));
    onSeatInputChange(String(next));
  };

  return (
    <article className="card trip-card" aria-label={`Bus trip ${event.name}`}>
      <div className="trip-top">
        <div className="trip-heading">
          <h3 className="trip-title">{event.name}</h3>
          <div className="trip-meta-line">
            <ClockIcon size={14} />
            <span>{formatDateTime(event.departureTime)}</span>
            <span className="dot-sep" aria-hidden="true">
              •
            </span>
            <span>By {event.organizerName}</span>
          </div>
        </div>
        <span className={`badge ${badgeClass}`}>
          {event.availableSeats === 0
            ? 'Sold Out'
            : `${event.availableSeats} / ${event.capacity} left`}
        </span>
      </div>

      {(event.origin || event.destination) && (
        <div className="route-box">
          <div className="route-stop">
            <span className="route-node route-node-origin" aria-hidden="true" />
            <span>{event.origin || 'Origin'}</span>
          </div>
          <ArrowRightIcon size={15} className="route-arrow" />
          <div className="route-stop">
            <span className="route-node route-node-dest" aria-hidden="true" />
            <span>{event.destination || 'Destination'}</span>
          </div>
        </div>
      )}

      <div className="inventory-block">
        <div className="inventory-header">
          <span>Seat Allocation</span>
          <span>{occupiedPct}% allocated</span>
        </div>
        <div
          className="seat-bar"
          role="progressbar"
          aria-label={`Seat occupancy for ${event.name}: ${event.confirmedSeats} confirmed, ${event.activeHeldSeats} held, ${event.availableSeats} available out of ${event.capacity}`}
          aria-valuenow={event.confirmedSeats + event.activeHeldSeats}
          aria-valuemin={0}
          aria-valuemax={event.capacity}
          title="Confirmed (emerald) / Active Holds (amber)"
        >
          <div
            className="seat-bar-confirmed"
            style={{ width: `${confirmedPct}%` }}
          />
          <div className="seat-bar-held" style={{ width: `${heldPct}%` }} />
        </div>
        <div className="ledger-row">
          <span className="ledger-pill">
            <i className="legend-dot legend-avail" /> Avail {event.availableSeats}
          </span>
          <span className="ledger-pill">
            <i className="legend-dot legend-held" /> Held {event.activeHeldSeats}
          </span>
          <span className="ledger-pill">
            <i className="legend-dot legend-booked" /> Booked {event.confirmedSeats}
          </span>
          <span className="ledger-pill">Cap {event.capacity}</span>
        </div>
      </div>

      <div className="trip-actions">
        <div className="hold-controls">
          <div className="seat-stepper">
            <button
              type="button"
              className="stepper-btn"
              aria-label={`Decrease seats for ${event.name}`}
              disabled={!canStepDown || holding}
              onClick={() => stepSeats(-1)}
            >
              −
            </button>
            <input
              type="number"
              min={1}
              max={Math.max(1, event.availableSeats)}
              value={seatInput}
              disabled={event.availableSeats === 0 || holding}
              aria-label={`Seats to hold for ${event.name}`}
              onChange={(e) => onSeatInputChange(e.target.value)}
            />
            <button
              type="button"
              className="stepper-btn"
              aria-label={`Increase seats for ${event.name}`}
              disabled={!canStepUp || holding}
              onClick={() => stepSeats(1)}
            >
              +
            </button>
          </div>

          <button
            type="button"
            className="btn btn-primary hold-submit-btn"
            disabled={event.availableSeats === 0 || holding}
            onClick={onPlaceHold}
          >
            {holding ? 'Holding...' : 'Hold Seats (2m TTL)'}
          </button>
        </div>

        <button
          type="button"
          className="btn btn-ghost btn-sm trip-details-btn"
          disabled={inspecting}
          onClick={onInspect}
        >
          <InfoIcon size={15} />
          <span>{inspecting ? 'Loading...' : 'Trip Details'}</span>
        </button>
      </div>
    </article>
  );
}
