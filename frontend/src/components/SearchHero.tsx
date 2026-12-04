import React from 'react';
import heroCoachImg from '../assets/hero-coach.jpg';
import {
  CalendarIcon,
  MapPinIcon,
  SearchIcon,
  SwapIcon,
} from './Icons';

interface SearchHeroProps {
  origin: string;
  destination: string;
  departureDate: string;
  originSuggestions: string[];
  destinationSuggestions: string[];
  hasActiveFilters: boolean;
  onOriginChange: (value: string) => void;
  onDestinationChange: (value: string) => void;
  onDepartureDateChange: (value: string) => void;
  onSwapLocations: () => void;
  onSearchSubmit: (e: React.FormEvent) => void;
  onClearFilters: () => void;
}

export function SearchHero({
  origin,
  destination,
  departureDate,
  originSuggestions,
  destinationSuggestions,
  hasActiveFilters,
  onOriginChange,
  onDestinationChange,
  onDepartureDateChange,
  onSwapLocations,
  onSearchSubmit,
  onClearFilters,
}: SearchHeroProps) {
  return (
    <section className="hero-section" aria-label="Search intercity bus trips">
      <div className="hero-banner">
        <img
          src={heroCoachImg}
          alt="SwiftShuttle express motorcoach traveling along a coastal highway"
          className="hero-banner-img"
        />
        <div className="hero-banner-overlay" />

        <div className="hero-content">
          <span className="hero-kicker">SwiftShuttle Express Network</span>
          <h1>Book reliable intercity buses &amp; express shuttles</h1>
          <p>
            Inspect live seat availability, pick seats on the coach layout, and hold
            them safely for 2 minutes before confirming your ticket.
          </p>
        </div>
      </div>

      <form className="search-widget" onSubmit={onSearchSubmit}>
        <div className="search-fields">
          <div className="search-field">
            <label htmlFor="search-origin">From</label>
            <div className="search-input-wrap">
              <MapPinIcon size={16} className="search-field-icon" />
              <input
                id="search-origin"
                type="text"
                list="origin-options"
                placeholder="Any departure city or hub"
                value={origin}
                onChange={(e) => onOriginChange(e.target.value)}
              />
            </div>
            <datalist id="origin-options">
              {originSuggestions.map((item) => (
                <option key={item} value={item} />
              ))}
            </datalist>
          </div>

          <button
            type="button"
            className="swap-btn"
            aria-label="Swap origin and destination"
            title="Swap origin and destination"
            onClick={onSwapLocations}
          >
            <SwapIcon size={16} />
          </button>

          <div className="search-field">
            <label htmlFor="search-destination">To</label>
            <div className="search-input-wrap">
              <MapPinIcon size={16} className="search-field-icon" />
              <input
                id="search-destination"
                type="text"
                list="destination-options"
                placeholder="Any arrival city or terminal"
                value={destination}
                onChange={(e) => onDestinationChange(e.target.value)}
              />
            </div>
            <datalist id="destination-options">
              {destinationSuggestions.map((item) => (
                <option key={item} value={item} />
              ))}
            </datalist>
          </div>

          <div className="search-field search-field-date">
            <label htmlFor="search-date">Departure date</label>
            <div className="search-input-wrap">
              <CalendarIcon size={16} className="search-field-icon" />
              <input
                id="search-date"
                type="date"
                value={departureDate}
                onChange={(e) => onDepartureDateChange(e.target.value)}
              />
            </div>
          </div>

          <div className="search-submit-group">
            <button type="submit" className="btn btn-primary btn-lg search-submit-btn">
              <SearchIcon size={16} />
              <span>Search Buses</span>
            </button>
            {hasActiveFilters && (
              <button
                type="button"
                className="btn btn-text btn-sm"
                onClick={onClearFilters}
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </form>
    </section>
  );
}
