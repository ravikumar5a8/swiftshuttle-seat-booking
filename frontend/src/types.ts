export interface User {
  id: string;
  name: string;
  email: string;
}

export interface EventSummary {
  id: string;
  organizerId: string;
  organizerName: string;
  name: string;
  origin: string;
  destination: string;
  coachType: string;
  departureTime: string | null;
  arrivalTime: string | null;
  priceInr: number | null;
  capacity: number;
  availableSeats: number;
  activeHeldSeats: number;
  confirmedSeats: number;
  createdAt: string;
}

export interface HoldItem {
  id: string;
  eventId: string;
  userId: string;
  seats: number;
  status: 'active' | 'confirmed' | 'cancelled' | 'expired';
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
  eventName: string;
  origin: string;
  destination: string;
  departureTime: string | null;
}

export interface BookingItem {
  id: string;
  eventId: string;
  holdId: string;
  userId: string;
  seats: number;
  status: 'confirmed' | 'cancelled';
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
  cancelledAt: string | null;
  eventName: string;
  origin: string;
  destination: string;
  departureTime: string | null;
}
