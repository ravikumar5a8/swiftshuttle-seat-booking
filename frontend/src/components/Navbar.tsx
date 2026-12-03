import React from 'react';
import type { User } from '../types';
import { formatSyncTime } from '../utils';
import { BusIcon } from './Icons';

export type NavTab = 'browse' | 'my-bookings';

interface NavbarProps {
  user: User;
  tab: NavTab;
  eventsCount: number;
  activeItemsCount: number;
  activeHoldCount: number;
  isRefreshing: boolean;
  lastSyncedAt: number | null;
  syncError: string | null;
  onTabChange: (tab: NavTab) => void;
  onLogout: () => void;
}

export function Navbar({
  user,
  tab,
  eventsCount,
  activeItemsCount,
  activeHoldCount,
  isRefreshing,
  lastSyncedAt,
  syncError,
  onTabChange,
  onLogout,
}: NavbarProps) {
  return (
    <header className="navbar">
      <div className="brand">
        <div className="brand-badge">
          <BusIcon size={20} />
        </div>
        <div className="brand-copy">
          <span>SwiftShuttle</span>
          <small>Seat Dispatch</small>
        </div>
      </div>

      <nav className="nav-tabs" aria-label="Primary navigation">
        <button
          type="button"
          className={`tab-btn ${tab === 'browse' ? 'active' : ''}`}
          aria-current={tab === 'browse' ? 'page' : undefined}
          onClick={() => onTabChange('browse')}
        >
          <span>Browse Trips</span>
          <span className="tab-count">{eventsCount}</span>
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'my-bookings' ? 'active' : ''}`}
          aria-current={tab === 'my-bookings' ? 'page' : undefined}
          onClick={() => onTabChange('my-bookings')}
        >
          <span>My Bookings</span>
          <span className={`tab-count ${activeHoldCount > 0 ? 'tab-count-urgent' : ''}`}>
            {activeItemsCount}
          </span>
        </button>
      </nav>

      <div className="nav-user">
        <div
          className={`sync-pill ${syncError ? 'sync-pill-error' : ''}`}
          title={syncError ?? `Last synced at ${formatSyncTime(lastSyncedAt)}`}
        >
          <span className={`sync-dot ${isRefreshing ? 'sync-dot-busy' : ''}`} />
          <span>
            {syncError
              ? 'Sync issue'
              : isRefreshing
                ? 'Syncing...'
                : `Live · ${formatSyncTime(lastSyncedAt)}`}
          </span>
        </div>
        <span className="user-pill" title={user.email}>
          {user.name}
        </span>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onLogout}>
          Sign out
        </button>
      </div>
    </header>
  );
}
