import React, { useEffect } from 'react';
import { CloseIcon } from './Icons';

export interface NewTripFormState {
  name: string;
  origin: string;
  destination: string;
  operatorName: string;
  coachType: string;
  departureTime: string;
  arrivalTime: string;
  priceInr: string;
  capacity: number;
}

interface CreateTripModalProps {
  open: boolean;
  trip: NewTripFormState;
  loading: boolean;
  onChange: (updater: (prev: NewTripFormState) => NewTripFormState) => void;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function CreateTripModal({
  open,
  trip,
  loading,
  onChange,
  onClose,
  onSubmit,
}: CreateTripModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal-panel create-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-trip-title"
      >
        <div className="modal-header">
          <div>
            <span className="modal-kicker">Route Dispatch</span>
            <h2 id="create-trip-title">Publish Bus or Shuttle Trip</h2>
          </div>
          <button
            type="button"
            className="icon-close-btn"
            aria-label="Close publish trip dialog"
            onClick={onClose}
          >
            <CloseIcon size={18} />
          </button>
        </div>

        <form onSubmit={onSubmit} className="create-trip-form">
          <div className="modal-form-grid">
            <div className="field">
              <label htmlFor="trip-name">Service / Trip Name</label>
              <input
                id="trip-name"
                required
                minLength={2}
                maxLength={140}
                placeholder="Hyderabad – Vijayawada Express"
                value={trip.name}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, name: e.target.value }))
                }
              />
            </div>

            <div className="field">
              <label htmlFor="trip-capacity">Coach Seat Capacity</label>
              <input
                id="trip-capacity"
                type="number"
                required
                min={1}
                max={100000}
                value={trip.capacity}
                onChange={(e) =>
                  onChange((prev) => ({
                    ...prev,
                    capacity: Number(e.target.value),
                  }))
                }
              />
            </div>

            <div className="field">
              <label htmlFor="trip-origin">Origin Terminal</label>
              <input
                id="trip-origin"
                required
                maxLength={100}
                placeholder="Hyderabad MGBS"
                value={trip.origin}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, origin: e.target.value }))
                }
              />
            </div>

            <div className="field">
              <label htmlFor="trip-destination">Destination Hub</label>
              <input
                id="trip-destination"
                required
                maxLength={100}
                placeholder="Vijayawada PNBS"
                value={trip.destination}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, destination: e.target.value }))
                }
              />
            </div>

            <div className="field">
              <label htmlFor="trip-operator">Operator Name (Optional)</label>
              <input
                id="trip-operator"
                maxLength={100}
                placeholder="SwiftShuttle Intercity"
                value={trip.operatorName}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, operatorName: e.target.value }))
                }
              />
            </div>

            <div className="field">
              <label htmlFor="trip-coach-type">Coach Category</label>
              <select
                id="trip-coach-type"
                value={trip.coachType}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, coachType: e.target.value }))
                }
              >
                <option value="AC Seater">AC Seater</option>
                <option value="AC Sleeper">AC Sleeper</option>
                <option value="Volvo-Style Multi-Axle AC">
                  Volvo-Style Multi-Axle AC
                </option>
                <option value="Volvo-Style AC Seater">
                  Volvo-Style AC Seater
                </option>
                <option value="Express Non-AC Seater">
                  Express Non-AC Seater
                </option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="trip-departure">Departure Date &amp; Time (Optional)</label>
              <input
                id="trip-departure"
                type="datetime-local"
                value={trip.departureTime}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, departureTime: e.target.value }))
                }
              />
            </div>

            <div className="field">
              <label htmlFor="trip-arrival">Arrival Date &amp; Time (Optional)</label>
              <input
                id="trip-arrival"
                type="datetime-local"
                value={trip.arrivalTime}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, arrivalTime: e.target.value }))
                }
              />
            </div>
          </div>

          <div className="field" style={{ maxWidth: 260 }}>
            <label htmlFor="trip-price">Ticket Price INR (Optional)</label>
            <input
              id="trip-price"
              type="number"
              min={0}
              max={100000}
              placeholder="e.g. 650"
              value={trip.priceInr}
              onChange={(e) =>
                onChange((prev) => ({ ...prev, priceInr: e.target.value }))
              }
            />
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-outline" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Publishing...' : 'Publish Trip'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
