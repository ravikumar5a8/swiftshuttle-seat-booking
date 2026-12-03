import React, { useEffect } from 'react';
import type { EventSummary } from '../types';
import { formatDateTime, getTripAvailabilityState } from '../utils';
import { ArrowRightIcon, CloseIcon, RefreshIcon } from './Icons';

interface TripDetailsModalProps {
  event: EventSummary | null;
  seatInput: string;
  syncing: boolean;
  holding: boolean;
  onSeatInputChange: (value: string) => void;
  onPlaceHold: () => void;
  onSync: () => void;
  onClose: () => void;
}

export function TripDetailsModal({
  event,
  seatInput,
  syncing,
  holding,
  onSeatInputChange,
  onPlaceHold,
  onSync,
  onClose,
}: TripDetailsModalProps) {
  useEffect(() => {
    if (!event) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [event, onClose]);

  if (!event) return null;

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

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="card modal-dialog modal-dialog-wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="trip-details-title"
      >
        <div className="modal-header">
          <div>
            <span className="eyebrow">Live Reconciled Ledger</span>
            <h2 id="trip-details-title">{event.name}</h2>
          </div>
          <div className="header-actions">
            <span className={`badge ${badgeClass}`}>
              {event.availableSeats === 0
                ? 'Sold Out'
                : `${event.availableSeats} / ${event.capacity} left`}
            </span>
            <button
              type="button"
              className="icon-btn"
              aria-label="Close trip details"
              onClick={onClose}
            >
              <CloseIcon size={18} />
            </button>
          </div>
        </div>

        {(event.origin || event.destination) && (
          <div className="route-box route-box-lg">
            <div className="route-stop">
              <span className="route-node route-node-origin" aria-hidden="true" />
              <span>{event.origin || 'Origin'}</span>
            </div>
            <ArrowRightIcon size={16} className="route-arrow" />
            <div className="route-stop">
              <span className="route-node route-node-dest" aria-hidden="true" />
              <span>{event.destination || 'Destination'}</span>
            </div>
          </div>
        )}

        <div className="details-meta-grid">
          <div className="detail-item">
            <span>Departure</span>
            <strong>{formatDateTime(event.departureTime)}</strong>
          </div>
          <div className="detail-item">
            <span>Organizer</span>
            <strong>{event.organizerName}</strong>
          </div>
          <div className="detail-item">
            <span>Created</span>
            <strong>{formatDateTime(event.createdAt)}</strong>
          </div>
          <div className="detail-item">
            <span>Trip ID</span>
            <strong className="mono">{event.id}</strong>
          </div>
        </div>

        <div className="details-ledger-grid">
          <div className="detail-ledger-cell">
            <span>Available</span>
            <strong className="stat-value-emerald">{event.availableSeats}</strong>
          </div>
          <div className="detail-ledger-cell">
            <span>Active Held</span>
            <strong className="stat-value-amber">{event.activeHeldSeats}</strong>
          </div>
          <div className="detail-ledger-cell">
            <span>Confirmed</span>
            <strong>{event.confirmedSeats}</strong>
          </div>
          <div className="detail-ledger-cell">
            <span>Capacity</span>
            <strong>{event.capacity}</strong>
          </div>
        </div>

        <div
          className="seat-bar"
          role="progressbar"
          aria-label={`Detailed seat occupancy for ${event.name}`}
          aria-valuenow={event.confirmedSeats + event.activeHeldSeats}
          aria-valuemin={0}
          aria-valuemax={event.capacity}
          style={{ marginTop: 14 }}
        >
          <div
            className="seat-bar-confirmed"
            style={{ width: `${confirmedPct}%` }}
          />
          <div className="seat-bar-held" style={{ width: `${heldPct}%` }} />
        </div>

        <div className="modal-footer modal-footer-split">
          <div className="hold-controls">
            <input
              type="number"
              min={1}
              max={Math.max(1, event.availableSeats)}
              value={seatInput}
              disabled={event.availableSeats === 0 || holding}
              aria-label={`Seats to hold for ${event.name}`}
              style={{ width: 84 }}
              onChange={(e) => onSeatInputChange(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-primary"
              disabled={event.availableSeats === 0 || holding}
              onClick={onPlaceHold}
            >
              {holding ? 'Holding...' : 'Hold Seats (2m TTL)'}
            </button>
          </div>

          <div className="header-actions">
            <button
              type="button"
              className="btn btn-ghost"
              disabled={syncing}
              onClick={onSync}
            >
              <RefreshIcon size={15} />
              <span>{syncing ? 'Syncing...' : 'Sync Trip'}</span>
            </button>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
