import React from 'react';
import { BusIcon, ClockIcon, ShieldCheckIcon, TicketIcon } from './Icons';

interface AuthViewProps {
  authMode: 'login' | 'signup';
  authForm: { name: string; email: string; password: string };
  loading: boolean;
  errorMsg: string | null;
  onModeChange: (mode: 'login' | 'signup') => void;
  onFieldChange: (field: 'name' | 'email' | 'password', value: string) => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function AuthView({
  authMode,
  authForm,
  loading,
  errorMsg,
  onModeChange,
  onFieldChange,
  onSubmit,
}: AuthViewProps) {
  return (
    <div className="auth-shell">
      <div className="auth-grid">
        <section className="auth-hero" aria-label="SwiftShuttle platform overview">
          <div className="auth-brand-row">
            <div className="brand-badge brand-badge-lg">
              <BusIcon size={24} />
            </div>
            <div>
              <span className="eyebrow">Intercity &amp; Shuttle Transit</span>
              <h1 className="auth-title">SwiftShuttle Seat Booking</h1>
            </div>
          </div>

          <p className="auth-lead">
            Real-time limited-capacity seat reservations engineered for strict inventory
            integrity under concurrent passenger demand.
          </p>

          <div className="feature-stack">
            <div className="feature-item">
              <div className="feature-icon">
                <ShieldCheckIcon size={18} />
              </div>
              <div>
                <strong>Zero-Oversell Locking</strong>
                <p>
                  Row-locked PostgreSQL transactions guarantee seat capacity is never
                  exceeded.
                </p>
              </div>
            </div>

            <div className="feature-item">
              <div className="feature-icon">
                <ClockIcon size={18} />
              </div>
              <div>
                <strong>2-Minute Automatic Hold TTL</strong>
                <p>
                  Unconfirmed holds expire automatically and return seats immediately to
                  live inventory.
                </p>
              </div>
            </div>

            <div className="feature-item">
              <div className="feature-icon">
                <TicketIcon size={18} />
              </div>
              <div>
                <strong>Idempotent Confirmations</strong>
                <p>
                  Safe network retries via persisted <code>Idempotency-Key</code>{' '}
                  records prevent duplicate bookings.
                </p>
              </div>
            </div>
          </div>
        </section>

        <section className="card auth-card" aria-label="Account authentication">
          <div className="segmented" role="tablist" aria-label="Authentication mode">
            <button
              type="button"
              role="tab"
              aria-selected={authMode === 'login'}
              className={authMode === 'login' ? 'active' : ''}
              onClick={() => onModeChange('login')}
            >
              Log in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={authMode === 'signup'}
              className={authMode === 'signup' ? 'active' : ''}
              onClick={() => onModeChange('signup')}
            >
              Create account
            </button>
          </div>

          <div className="auth-card-heading">
            <h2>
              {authMode === 'login' ? 'Welcome back' : 'Start booking seats'}
            </h2>
            <p className="meta-text">
              {authMode === 'login'
                ? 'Sign in to reserve seats, manage active holds, or publish routes.'
                : 'Create a passenger account to hold seats and confirm bookings.'}
            </p>
          </div>

          {errorMsg && (
            <div className="alert alert-error" role="alert">
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={onSubmit}>
            {authMode === 'signup' && (
              <div className="form-group">
                <label htmlFor="auth-name">Full Name</label>
                <input
                  id="auth-name"
                  type="text"
                  autoComplete="name"
                  required
                  minLength={2}
                  maxLength={80}
                  placeholder="Ravi Kumar"
                  value={authForm.name}
                  onChange={(e) => onFieldChange('name', e.target.value)}
                />
              </div>
            )}

            <div className="form-group">
              <label htmlFor="auth-email">Email Address</label>
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                required
                placeholder="passenger@example.com"
                value={authForm.email}
                onChange={(e) => onFieldChange('email', e.target.value)}
              />
            </div>

            <div className="form-group">
              <label htmlFor="auth-password">Password</label>
              <input
                id="auth-password"
                type="password"
                autoComplete={
                  authMode === 'signup' ? 'new-password' : 'current-password'
                }
                required
                minLength={authMode === 'signup' ? 6 : 1}
                placeholder={
                  authMode === 'signup'
                    ? 'Minimum 6 characters'
                    : 'Enter your password'
                }
                value={authForm.password}
                onChange={(e) => onFieldChange('password', e.target.value)}
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary btn-full"
              disabled={loading}
            >
              {loading
                ? 'Authenticating...'
                : authMode === 'signup'
                  ? 'Create Account'
                  : 'Log In to SwiftShuttle'}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
