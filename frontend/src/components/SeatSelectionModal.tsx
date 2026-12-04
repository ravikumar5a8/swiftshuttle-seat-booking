import React, { useEffect, useMemo, useState } from 'react';
import type { EventSummary, HoldItem } from '../types';
import {
  buildCoachSeatLayout,
  formatCountdown,
  formatDateTime,
  formatDuration,
  formatFareInr,
  getRememberedSeatLabels,
  getTripAvailabilityState,
} from '../utils';
import {
  AlertCircleIcon,
  ArrowRightIcon,
  CheckCircleIcon,
  ClockIcon,
  CloseIcon,
  RefreshIcon,
  ShieldCheckIcon,
  SteeringWheelIcon,
} from './Icons';

interface SeatSelectionModalProps {
  event: EventSummary | null;
  activeTripHolds: HoldItem[];
  nowMs: number;
  syncing: boolean;
  holding: boolean;
  loadingAction: string | null;
  modalError: string | null;
  modalSuccess: string | null;
  onSync: () => void;
  onPlaceHold: (seats: number, seatLabels: string[]) => Promise<boolean>;
  onConfirmHold: (hold: HoldItem) => void;
  onCancelHold: (holdId: string) => void;
  onOpenMyBookings: () => void;
  onClose: () => void;
}

export function SeatSelectionModal({
  event,
  activeTripHolds,
  nowMs,
  syncing,
  holding,
  loadingAction,
  modalError,
  modalSuccess,
  onSync,
  onPlaceHold,
  onConfirmHold,
  onCancelHold,
  onOpenMyBookings,
  onClose,
}: SeatSelectionModalProps) {
  const [selectedLabels, setSelectedLabels] = useState<string[]>([]);
  const [manualSeatCount, setManualSeatCount] = useState<string>('1');
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!event) return;
    setSelectedLabels([]);
    setManualSeatCount(event.availableSeats > 0 ? '1' : '0');
    setLocalError(null);
  }, [event?.id]);

  useEffect(() => {
    if (!event) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [event, onClose]);

  const coachLayout = useMemo(() => {
    if (!event) return { seats: [], isPreviewCapped: false };
    return buildCoachSeatLayout(event, 80);
  }, [event]);

  const availableLabels = useMemo(
    () => coachLayout.seats.filter((s) => s.state === 'available').map((s) => s.label),
    [coachLayout.seats]
  );

  // Trim selected labels if live availability drops while modal is open
  useEffect(() => {
    if (!event) return;
    const availSet = new Set(availableLabels);
    setSelectedLabels((prev) => {
      const next = prev.filter((lbl) => availSet.has(lbl));
      if (next.length > event.availableSeats) {
        return next.slice(0, event.availableSeats);
      }
      return next.length === prev.length ? prev : next;
    });
  }, [availableLabels, event]);

  const rows = useMemo(() => {
    const grouped: Array<typeof coachLayout.seats> = [];
    for (let i = 0; i < coachLayout.seats.length; i += 4) {
      grouped.push(coachLayout.seats.slice(i, i + 4));
    }
    return grouped;
  }, [coachLayout.seats]);

  if (!event) return null;

  const availabilityState = getTripAvailabilityState(event);
  const statusPillClass =
    availabilityState === 'sold-out'
      ? 'status-pill status-pill-soldout'
      : availabilityState === 'low'
        ? 'status-pill status-pill-low'
        : 'status-pill status-pill-available';

  const effectiveSeatCount =
    selectedLabels.length > 0
      ? selectedLabels.length
      : Number.isInteger(Number(manualSeatCount)) && Number(manualSeatCount) > 0
        ? Number(manualSeatCount)
        : 0;

  const formattedUnitFare = formatFareInr(event.priceInr);
  const formattedTotalFare =
    event.priceInr && effectiveSeatCount > 0
      ? formatFareInr(event.priceInr * effectiveSeatCount)
      : null;
  const durationLabel = formatDuration(event.departureTime, event.arrivalTime);

  const toggleSeatLabel = (label: string) => {
    setLocalError(null);
    setSelectedLabels((prev) => {
      const exists = prev.includes(label);
      const next = exists ? prev.filter((l) => l !== label) : [...prev, label];
      setManualSeatCount(String(next.length));
      return next;
    });
  };

  const handleStepperChange = (nextCount: number) => {
    setLocalError(null);
    const clamped = Math.max(0, Math.min(event.availableSeats, nextCount));
    setManualSeatCount(String(clamped));
    setSelectedLabels(availableLabels.slice(0, clamped));
  };

  const handleManualInput = (raw: string) => {
    setLocalError(null);
    setManualSeatCount(raw);
    const parsed = Number(raw);
    if (raw.trim() === '' || !Number.isInteger(parsed) || parsed <= 0) {
      setSelectedLabels([]);
      return;
    }
    const capped = Math.min(parsed, availableLabels.length, event.availableSeats);
    setSelectedLabels(availableLabels.slice(0, capped));
  };

  const handleHoldSubmit = async () => {
    setLocalError(null);
    const trimmed = manualSeatCount.trim();
    const count =
      selectedLabels.length > 0 ? selectedLabels.length : Number(trimmed);

    if (
      (selectedLabels.length === 0 && !/^\d+$/.test(trimmed)) ||
      !Number.isSafeInteger(count) ||
      count < 1
    ) {
      setLocalError('Select at least 1 available seat on the coach or enter a seat count.');
      return;
    }
    if (count > event.availableSeats) {
      setLocalError(`Only ${event.availableSeats} seat(s) remain available on this trip.`);
      return;
    }

    const ok = await onPlaceHold(count, selectedLabels);
    if (ok) {
      setSelectedLabels([]);
      setManualSeatCount('1');
    }
  };

  const activeError = localError || modalError;

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal-panel seat-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="seat-modal-title"
      >
        <div className="modal-header">
          <div>
            <div className="modal-title-row">
              <h2 id="seat-modal-title">{event.name}</h2>
              <span className={statusPillClass}>
                {event.availableSeats === 0
                  ? 'Sold Out'
                  : `${event.availableSeats} of ${event.capacity} seats left`}
              </span>
            </div>
            <div className="modal-route-sub">
              <span>{event.origin || 'Origin Terminal'}</span>
              <ArrowRightIcon size={14} />
              <span>{event.destination || 'Destination Hub'}</span>
              <span className="dot-sep" aria-hidden="true">
                •
              </span>
              <span>{formatDateTime(event.departureTime)}</span>
            </div>
          </div>

          <div className="modal-header-actions">
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={syncing}
              onClick={onSync}
            >
              <RefreshIcon size={14} />
              <span>{syncing ? 'Syncing...' : 'Refresh'}</span>
            </button>
            <button
              type="button"
              className="icon-close-btn"
              aria-label="Close seat selection"
              onClick={onClose}
            >
              <CloseIcon size={18} />
            </button>
          </div>
        </div>

        {activeError && (
          <div className="banner banner-error" role="alert">
            <AlertCircleIcon size={17} />
            <span>{activeError}</span>
          </div>
        )}

        {modalSuccess && (
          <div className="banner banner-success" role="status" aria-live="polite">
            <div className="banner-msg">
              <CheckCircleIcon size={17} />
              <span>{modalSuccess}</span>
            </div>
            <div className="banner-actions">
              <button
                type="button"
                className="btn btn-success btn-sm"
                onClick={onOpenMyBookings}
              >
                Open My Bookings
              </button>
            </div>
          </div>
        )}

        <div className="seat-modal-body">
          <section className="coach-panel" aria-label="Coach seat layout">
            <div className="seat-legend" aria-label="Seat status legend">
              <span className="legend-item">
                <span className="legend-swatch swatch-available" /> Available
              </span>
              <span className="legend-item">
                <span className="legend-swatch swatch-selected" /> Selected
              </span>
              <span className="legend-item">
                <span className="legend-swatch swatch-booked" /> Booked
              </span>
              <span className="legend-item">
                <span className="legend-swatch swatch-held" /> Held / Unavailable
              </span>
            </div>

            <div className="coach-shell">
              <div className="coach-front">
                <span className="coach-door-label">Entrance</span>
                <span className="coach-driver-badge">
                  <SteeringWheelIcon size={16} />
                  <span>Driver</span>
                </span>
              </div>

              <div className="coach-rows" role="group" aria-label="Coach seats">
                {rows.map((rowSeats, rowIdx) => {
                  const left = rowSeats.slice(0, 2);
                  const right = rowSeats.slice(2, 4);
                  return (
                    <div key={rowIdx} className="coach-row">
                      <div className="coach-pair">
                        {left.map((seat) => {
                          const isSelected = selectedLabels.includes(seat.label);
                          const visualClass = isSelected
                            ? 'seat-btn-selected'
                            : `seat-btn-${seat.state}`;
                          return (
                            <button
                              key={seat.label}
                              type="button"
                              className={`seat-btn ${visualClass}`}
                              disabled={seat.state !== 'available' || holding}
                              aria-pressed={isSelected}
                              aria-label={`Seat ${seat.label} (${
                                isSelected ? 'selected' : seat.state
                              })`}
                              onClick={() => toggleSeatLabel(seat.label)}
                            >
                              {seat.label}
                            </button>
                          );
                        })}
                      </div>

                      <div className="coach-aisle" aria-hidden="true">
                        {rowIdx + 1}
                      </div>

                      <div className="coach-pair">
                        {right.map((seat) => {
                          const isSelected = selectedLabels.includes(seat.label);
                          const visualClass = isSelected
                            ? 'seat-btn-selected'
                            : `seat-btn-${seat.state}`;
                          return (
                            <button
                              key={seat.label}
                              type="button"
                              className={`seat-btn ${visualClass}`}
                              disabled={seat.state !== 'available' || holding}
                              aria-pressed={isSelected}
                              aria-label={`Seat ${seat.label} (${
                                isSelected ? 'selected' : seat.state
                              })`}
                              onClick={() => toggleSeatLabel(seat.label)}
                            >
                              {seat.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <p className="coach-footnote">
              {coachLayout.isPreviewCapped
                ? `Showing an 80-seat coach preview (${event.capacity} total seats). Use the seat count control to reserve up to ${event.availableSeats} seats.`
                : 'Click available seats to choose your preference. Holds lock exact seat counts atomically in PostgreSQL.'}
            </p>
          </section>

          <aside className="checkout-panel" aria-label="Booking summary and hold checkout">
            <div className="summary-card">
              <h3>Booking Summary</h3>

              <div className="summary-ledger">
                <div>
                  <span>Available</span>
                  <strong>{event.availableSeats}</strong>
                </div>
                <div>
                  <span>Held</span>
                  <strong>{event.activeHeldSeats}</strong>
                </div>
                <div>
                  <span>Booked</span>
                  <strong>{event.confirmedSeats}</strong>
                </div>
                <div>
                  <span>Capacity</span>
                  <strong>{event.capacity}</strong>
                </div>
              </div>

              <dl className="summary-list">
                <div>
                  <dt>Route</dt>
                  <dd>
                    {event.origin || 'Origin'} → {event.destination || 'Destination'}
                  </dd>
                </div>
                <div>
                  <dt>Coach &amp; Operator</dt>
                  <dd>
                    {event.coachType || 'AC Seater'} · {event.organizerName}
                  </dd>
                </div>
                <div>
                  <dt>Departure</dt>
                  <dd>{formatDateTime(event.departureTime)}</dd>
                </div>
                {event.arrivalTime && (
                  <div>
                    <dt>Est. Arrival</dt>
                    <dd>
                      {formatDateTime(event.arrivalTime)}
                      {durationLabel ? ` (${durationLabel})` : ''}
                    </dd>
                  </div>
                )}
                <div>
                  <dt>Selected seats</dt>
                  <dd>
                    {selectedLabels.length > 0 ? (
                      <strong>{selectedLabels.join(', ')}</strong>
                    ) : (
                      <span>
                        {effectiveSeatCount > 0
                          ? `${effectiveSeatCount} seat(s)`
                          : 'None selected'}
                      </span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Sample fare</dt>
                  <dd>
                    {formattedUnitFare ? (
                      <strong>
                        {formattedUnitFare} / seat
                        {formattedTotalFare
                          ? ` (${effectiveSeatCount} = ${formattedTotalFare})`
                          : ''}
                      </strong>
                    ) : (
                      <span>Fare not specified</span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Reservation terms</dt>
                  <dd>2-min protected hold · Illustrative schedule</dd>
                </div>
              </dl>

              <div className="quantity-row">
                <label htmlFor="modal-seat-count">Seat count</label>
                <div className="stepper-control">
                  <button
                    type="button"
                    aria-label="Decrease seat count"
                    disabled={
                      event.availableSeats === 0 || effectiveSeatCount <= 1 || holding
                    }
                    onClick={() => handleStepperChange(effectiveSeatCount - 1)}
                  >
                    −
                  </button>
                  <input
                    id="modal-seat-count"
                    type="number"
                    min={1}
                    max={Math.max(1, event.availableSeats)}
                    value={manualSeatCount}
                    disabled={event.availableSeats === 0 || holding}
                    onChange={(e) => handleManualInput(e.target.value)}
                  />
                  <button
                    type="button"
                    aria-label="Increase seat count"
                    disabled={
                      event.availableSeats === 0 ||
                      effectiveSeatCount >= event.availableSeats ||
                      holding
                    }
                    onClick={() => handleStepperChange(effectiveSeatCount + 1)}
                  >
                    +
                  </button>
                </div>
              </div>

              <button
                type="button"
                className="btn btn-primary btn-lg btn-full"
                disabled={event.availableSeats === 0 || holding}
                onClick={handleHoldSubmit}
              >
                {event.availableSeats === 0
                  ? 'Trip Sold Out'
                  : holding
                    ? 'Locking seats...'
                    : `Hold ${Math.max(1, effectiveSeatCount)} Seat(s) for 2 Minutes`}
              </button>
            </div>

            {activeTripHolds.length > 0 && (
              <div className="active-hold-box" aria-label="Your active holds for this trip">
                <div className="active-hold-box-head">
                  <div className="active-hold-title">
                    <ClockIcon size={16} />
                    <strong>Your Active Hold(s) on This Trip</strong>
                  </div>
                  <button
                    type="button"
                    className="text-link-btn"
                    onClick={onOpenMyBookings}
                  >
                    View all in My Bookings
                  </button>
                </div>

                {activeTripHolds.map((hold) => {
                  const { text, secondsLeft } = formatCountdown(
                    hold.expiresAt,
                    nowMs
                  );
                  const remembered = getRememberedSeatLabels(hold.id);
                  const isConfirming = loadingAction === `confirm-${hold.id}`;
                  const isCancelling = loadingAction === `cancel-hold-${hold.id}`;

                  return (
                    <div key={hold.id} className="hold-checkout-item">
                      <div className="hold-checkout-meta">
                        <div>
                          <strong>
                            {hold.seats} seat(s) held
                            {remembered.length > 0
                              ? ` (${remembered.join(', ')})`
                              : ''}
                          </strong>
                          <span className="mono-small">Hold #{hold.id.slice(0, 8)}</span>
                        </div>
                        <span
                          className={`countdown-badge ${
                            secondsLeft <= 20 ? 'countdown-badge-urgent' : ''
                          }`}
                        >
                          {secondsLeft === 0 ? 'Expiring...' : `Expires in ${text}`}
                        </span>
                      </div>

                      <div className="hold-checkout-actions">
                        <button
                          type="button"
                          className="btn btn-success btn-full"
                          disabled={
                            secondsLeft === 0 || isConfirming || isCancelling
                          }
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
                          disabled={isConfirming || isCancelling}
                          onClick={() => onCancelHold(hold.id)}
                        >
                          {isCancelling ? 'Releasing...' : 'Release'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
