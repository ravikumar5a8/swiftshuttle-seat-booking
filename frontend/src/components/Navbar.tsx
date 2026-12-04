import React from 'react';
import type { User } from '../types';
import { formatSyncTime } from '../utils';
import { BusIcon, PlusIcon } from './Icons';

export type NavTab = 'browse' | 'my-bookings';

interface NavbarProps {
  user: User;
  tab: NavTab;
  activeItemsCount: number;
  activeHoldCount: number;
  isRefreshing: boolean;
  lastSyncedAt: number | null;
  syncError: string | null;
  onTabChange: (tab: NavTab) => void;
  onOpenCreateTrip: () => void;
  onLogout: () => void;
}

export function Navbar({
  user,
  tab,
  activeItemsCount,
  activeHoldCount,
  isRefreshing,
  lastSyncedAt,
  syncError,
  onTabChange,
  onOpenCreateTrip,
  onLogout,
}: NavbarProps) {
  return (
    <header className="site-header">
      <div className="site-header-inner">
        <div className="header-left">
          <button
            type="button"
            className="brand-button"
            onClick={() => onTabChange('browse')}
          >
            <div className="brand-mark-box brand-mark-box-navy">
              <BusIcon size={18} />
            </div>
            <div className="brand-text">
              <span className="brand-wordmark">SwiftShuttle</span>
              <span className="brand-tagline">Intercity Coach</span>
            </div>
          </button>

          <nav className="primary-nav" aria-label="Main navigation">
            <button
              type="button"
              className={`nav-link ${tab === 'browse' ? 'active' : ''}`}
              aria-current={tab === 'browse' ? 'page' : undefined}
              onClick={() => onTabChange('browse')}
            >
              Home
            </button>
            <button
              type="button"
              className={`nav-link ${tab === 'my-bookings' ? 'active' : ''}`}
              aria-current={tab === 'my-bookings' ? 'page' : undefined}
              onClick={() => onTabChange('my-bookings')}
            >
              <span>My Bookings</span>
              {activeItemsCount > 0 && (
                <span
                  className={`nav-badge ${
                    activeHoldCount > 0 ? 'nav-badge-hold' : ''
                  }`}
                >
                  {activeItemsCount}
                </span>
              )}
            </button>
          </nav>
        </div>

        <div className="header-right">
          <span
            className={`sync-status ${syncError ? 'sync-status-error' : ''}`}
            title={syncError ?? `Last synced at ${formatSyncTime(lastSyncedAt)}`}
          >
            {syncError
              ? 'Sync issue'
              : isRefreshing
                ? 'Updating...'
                : `Synced ${formatSyncTime(lastSyncedAt)}`}
          </span>

          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={onOpenCreateTrip}
          >
            <PlusIcon size={15} />
            <span>Publish Trip</span>
          </button>

          <div className="account-chip" title={user.email}>
            <span className="account-avatar" aria-hidden="true">
              {user.name.trim().charAt(0).toUpperCase() || 'U'}
            </span>
            <span className="account-name">{user.name}</span>
          </div>

          <button type="button" className="btn btn-text btn-sm" onClick={onLogout}>
            Sign out
          </button>
        </div>
      </div>
    </header>
  );
}
