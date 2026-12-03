import React from 'react';
import type { FleetMetrics } from '../utils';

interface OverviewStripProps {
  metrics: FleetMetrics;
  onOpenMyBookings: () => void;
}

export function OverviewStrip({ metrics, onOpenMyBookings }: OverviewStripProps) {
  return (
    <section className="overview-strip" aria-label="Live fleet and booking summary">
      <div className="stat-card">
        <span className="stat-label">Active Routes</span>
        <strong className="stat-value">{metrics.totalTrips}</strong>
        <span className="stat-sub">
          {metrics.totalCapacity.toLocaleString()} total seats scheduled
        </span>
      </div>

      <div className="stat-card">
        <span className="stat-label">Live Seats Available</span>
        <strong className="stat-value stat-value-emerald">
          {metrics.totalAvailable}
        </strong>
        <span className="stat-sub">
          {metrics.totalHeld} held · {metrics.totalConfirmed} confirmed across fleet
        </span>
      </div>

      <button
        type="button"
        className={`stat-card stat-card-interactive ${
          metrics.activeHoldCount > 0 ? 'stat-card-highlight' : ''
        }`}
        onClick={onOpenMyBookings}
      >
        <span className="stat-label">Your Active Holds</span>
        <strong className="stat-value stat-value-amber">
          {metrics.activeHoldCount}
        </strong>
        <span className="stat-sub">
          {metrics.activeHoldCount > 0
            ? 'Click to confirm before TTL expires'
            : 'No pending 2-minute holds'}
        </span>
      </button>

      <div className="stat-card">
        <span className="stat-label">Your Confirmed Bookings</span>
        <strong className="stat-value">{metrics.confirmedBookingCount}</strong>
        <span className="stat-sub">Protected by idempotent confirmation keys</span>
      </div>
    </section>
  );
}
