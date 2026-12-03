import React, { useEffect } from 'react';
import { CloseIcon } from './Icons';

export interface NewTripFormState {
  name: string;
  origin: string;
  destination: string;
  departureTime: string;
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
        className="card modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-trip-title"
      >
        <div className="modal-header">
          <div>
            <span className="eyebrow">Dispatch Route</span>
            <h2 id="create-trip-title">Publish Limited-Capacity Bus Trip</h2>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close create trip dialog"
            onClick={onClose}
          >
            <CloseIcon size={18} />
          </button>
        </div>

        <form onSubmit={onSubmit}>
          <div className="modal-grid">
            <div className="form-group">
              <label htmlFor="trip-name">Trip Name</label>
              <input
                id="trip-name"
                required
                minLength={2}
                maxLength={140}
                placeholder="Airport Express #405"
                value={trip.name}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, name: e.target.value }))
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
                value={trip.capacity}
                onChange={(e) =>
                  onChange((prev) => ({
                    ...prev,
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
                maxLength={100}
                placeholder="Hyderabad Central"
                value={trip.origin}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, origin: e.target.value }))
                }
              />
            </div>

            <div className="form-group">
              <label htmlFor="trip-destination">Destination</label>
              <input
                id="trip-destination"
                required
                maxLength={100}
                placeholder="Bengaluru Majestic"
                value={trip.destination}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, destination: e.target.value }))
                }
              />
            </div>
          </div>

          <div className="form-group" style={{ maxWidth: 300 }}>
            <label htmlFor="trip-departure">Departure Time (Optional)</label>
            <input
              id="trip-departure"
              type="datetime-local"
              value={trip.departureTime}
              onChange={(e) =>
                onChange((prev) => ({ ...prev, departureTime: e.target.value }))
              }
            />
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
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
