import React, { useState } from 'react';
import authTerminalImg from '../assets/auth-terminal.jpg';
import {
  AlertCircleIcon,
  BusIcon,
  ClockIcon,
  EyeIcon,
  EyeOffIcon,
  ShieldCheckIcon,
  TicketIcon,
} from './Icons';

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
  const [showPassword, setShowPassword] = useState(false);

  return (
    <div className="auth-page">
      <aside className="auth-editorial" aria-label="SwiftShuttle travel service">
        <img
          src={authTerminalImg}
          alt="Modern SwiftShuttle passenger coach boarding at a sunlit terminal"
          className="auth-editorial-img"
        />
        <div className="auth-editorial-scrim" />

        <div className="auth-editorial-content">
          <div className="auth-brand-mark">
            <div className="brand-mark-box">
              <BusIcon size={20} />
            </div>
            <div>
              <span className="auth-brand-name">SwiftShuttle</span>
              <span className="auth-brand-sub">Intercity &amp; Express Coach</span>
            </div>
          </div>

          <div className="auth-editorial-copy">
            <h1>Intercity travel, reserved with certainty.</h1>
            <p>
              Browse scheduled routes, choose your coach seats on a live layout, and
              lock in your booking with real-time seat protection.
            </p>

            <ul className="auth-trust-list">
              <li>
                <ShieldCheckIcon size={17} />
                <span>Zero-oversell seat locking on every departure</span>
              </li>
              <li>
                <ClockIcon size={17} />
                <span>Protected 2-minute seat hold before confirmation</span>
              </li>
              <li>
                <TicketIcon size={17} />
                <span>Instant booking reference &amp; safe retry protection</span>
              </li>
            </ul>
          </div>
        </div>
      </aside>

      <main className="auth-form-panel">
        <div className="auth-form-container">
          <div className="auth-mobile-brand">
            <div className="brand-mark-box brand-mark-box-navy">
              <BusIcon size={18} />
            </div>
            <span className="brand-wordmark">SwiftShuttle</span>
          </div>

          <div className="auth-heading">
            <h2>
              {authMode === 'login'
                ? 'Sign in to SwiftShuttle'
                : 'Create your passenger account'}
            </h2>
            <p>
              {authMode === 'login'
                ? 'Access live bus schedules, manage active holds, and view your bookings.'
                : 'Register in seconds to reserve coach seats and manage trips.'}
            </p>
          </div>

          <div className="auth-switcher" role="tablist" aria-label="Authentication mode">
            <button
              type="button"
              role="tab"
              aria-selected={authMode === 'login'}
              className={authMode === 'login' ? 'active' : ''}
              onClick={() => onModeChange('login')}
            >
              Sign in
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

          {errorMsg && (
            <div className="banner banner-error" role="alert">
              <AlertCircleIcon size={17} />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={onSubmit} className="auth-form">
            {authMode === 'signup' && (
              <div className="field">
                <label htmlFor="auth-name">Full name</label>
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

            <div className="field">
              <label htmlFor="auth-email">Email address</label>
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

            <div className="field">
              <label htmlFor="auth-password">Password</label>
              <div className="password-input-wrap">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={
                    authMode === 'signup' ? 'new-password' : 'current-password'
                  }
                  required
                  minLength={authMode === 'signup' ? 6 : 1}
                  placeholder={
                    authMode === 'signup'
                      ? 'At least 6 characters'
                      : 'Enter your password'
                  }
                  value={authForm.password}
                  onChange={(e) => onFieldChange('password', e.target.value)}
                />
                <button
                  type="button"
                  className="password-toggle-btn"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((s) => !s)}
                >
                  {showPassword ? <EyeOffIcon size={17} /> : <EyeIcon size={17} />}
                </button>
              </div>
              {authMode === 'signup' && (
                <span className="field-hint">
                  Use at least 6 characters for account security.
                </span>
              )}
            </div>

            <button
              type="submit"
              className="btn btn-primary btn-lg btn-full"
              disabled={loading}
            >
              {loading
                ? 'Please wait...'
                : authMode === 'signup'
                  ? 'Create account & continue'
                  : 'Sign in'}
            </button>
          </form>

          <p className="auth-footer-switch">
            {authMode === 'login' ? (
              <>
                New to SwiftShuttle?{' '}
                <button
                  type="button"
                  className="text-link-btn"
                  onClick={() => onModeChange('signup')}
                >
                  Create an account
                </button>
              </>
            ) : (
              <>
                Already have an account?{' '}
                <button
                  type="button"
                  className="text-link-btn"
                  onClick={() => onModeChange('login')}
                >
                  Sign in instead
                </button>
              </>
            )}
          </p>
        </div>
      </main>
    </div>
  );
}
