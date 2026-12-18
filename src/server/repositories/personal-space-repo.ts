import { TableNames, type IDynamoStore } from './dynamo-store';

export type PersonalTripStatus = 'UPCOMING' | 'ACTIVE' | 'COMPLETED';
export type TrackingStage = 'CONFIRMED' | 'PACKED_SANITIZED' | 'OUT_FOR_DELIVERY' | 'DELIVERED';

export interface PersonalTrip {
  readonly tripId: string;
  readonly userSub: string;
  readonly destinationCity: string;
  readonly arrivalDate: string; // YYYY-MM-DD
  readonly departureDate: string; // YYYY-MM-DD
  readonly tripTitle: string;
  readonly status: PersonalTripStatus;
  readonly createdAtMs: number;
}

export interface RiderChatMessage {
  readonly sender: 'USER' | 'RIDER';
  readonly text: string;
  readonly timestampIso: string;
}

export interface PersonalBooking {
  readonly bookingId: string;
  readonly userSub: string;
  readonly tripId: string;
  readonly tripTitle: string;
  readonly destinationCity: string;
  readonly itemId: string;
  readonly skuId: string;
  readonly itemTitle: string;
  readonly category: string;
  readonly orderType: 'RENT' | 'BUY';
  readonly pricePaidInr: number;
  readonly sanitizationFeeInr: number;
  readonly deliveryHotel: string;
  readonly trackingStage: TrackingStage;
  readonly etaMinutes: number;
  readonly riderName: string;
  readonly riderPhone: string;
  readonly riderVehicle: string;
  readonly messages: readonly RiderChatMessage[];
  readonly reviewed: boolean;
  readonly createdAtMs: number;
}

const CITY_RIDERS: Record<string, { name: string; phone: string; vehicle: string; hotel: string }> = {
  MANALI: {
    name: 'Rohan Thakur',
    phone: '+91-98160-44219',
    vehicle: 'Himachal Electric Scooter · HP-58-E-2041',
    hotel: 'Mall Road / Old Manali Hotel Reception',
  },
  GORAKHPUR: {
    name: 'Vikram Yadav',
    phone: '+91-94152-77831',
    vehicle: 'Fog-Safe Delivery Van · UP-53-CT-8820',
    hotel: 'Civil Lines Wedding Venue / Hotel Desk',
  },
  NEW_DELHI: {
    name: 'Imran Khan',
    phone: '+91-98110-63294',
    vehicle: 'EV Cargo Bike · DL-3C-EV-4109',
    hotel: 'Connaught Place / New Delhi Hotel Concierge',
  },
  SHIMLA: {
    name: 'Deepak Sharma',
    phone: '+91-98162-51908',
    vehicle: 'Hill Runner EV · HP-01-A-7712',
    hotel: 'The Ridge / Shimla Hotel Reception',
  },
};

const STAGE_ORDER: readonly TrackingStage[] = [
  'CONFIRMED',
  'PACKED_SANITIZED',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

function userPk(userSub: string): string {
  return `PERSONAL#${userSub}`;
}

export class PersonalSpaceRepository {
  constructor(private readonly store: IDynamoStore) {}

  async listTrips(userSub: string): Promise<PersonalTrip[]> {
    const rows = await this.store.query({
      tableName: TableNames.activeZoneOrders,
      pkName: 'PK',
      pkValue: userPk(userSub),
      skName: 'SK',
      skBeginsWith: 'TRIPPLAN#',
      scanIndexForward: false,
    });
    return rows.map((r) => r as unknown as PersonalTrip);
  }

  async createTrip(params: {
    userSub: string;
    destinationCity: string;
    arrivalDate: string;
    departureDate: string;
    tripTitle?: string;
    nowMs?: number;
  }): Promise<PersonalTrip> {
    const nowMs = params.nowMs ?? Date.now();
    const city = params.destinationCity.trim().toUpperCase().replace(/\s+/g, '_');
    const prettyCity = city.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    const tripId = `TRIP-${city.slice(0, 4)}-${nowMs.toString(36).slice(-5).toUpperCase()}`;
    const today = new Date(nowMs).toISOString().slice(0, 10);
    const status: PersonalTripStatus =
      params.departureDate < today ? 'COMPLETED' : params.arrivalDate <= today ? 'ACTIVE' : 'UPCOMING';

    const trip: PersonalTrip = {
      tripId,
      userSub: params.userSub,
      destinationCity: city,
      arrivalDate: params.arrivalDate,
      departureDate: params.departureDate,
      tripTitle: params.tripTitle?.trim() || `${prettyCity} Winter Trip`,
      status,
      createdAtMs: nowMs,
    };

    await this.store.put(TableNames.activeZoneOrders, {
      PK: userPk(params.userSub),
      SK: `TRIPPLAN#${tripId}`,
      ...trip,
    });
    return trip;
  }

  async completeTrip(userSub: string, tripId: string): Promise<PersonalTrip> {
    const existing = (await this.store.get(TableNames.activeZoneOrders, {
      PK: userPk(userSub),
      SK: `TRIPPLAN#${tripId}`,
    })) as unknown as PersonalTrip | undefined;
    if (!existing) {
      throw new Error('Trip not found.');
    }
    const updated: PersonalTrip = { ...existing, status: 'COMPLETED' };
    await this.store.put(TableNames.activeZoneOrders, {
      PK: userPk(userSub),
      SK: `TRIPPLAN#${tripId}`,
      ...updated,
    });
    return updated;
  }

  async listBookings(userSub: string): Promise<PersonalBooking[]> {
    const rows = await this.store.query({
      tableName: TableNames.activeZoneOrders,
      pkName: 'PK',
      pkValue: userPk(userSub),
      skName: 'SK',
      skBeginsWith: 'BOOKING#',
      scanIndexForward: false,
    });
    return rows.map((r) => r as unknown as PersonalBooking);
  }

  async createBooking(params: {
    userSub: string;
    tripId?: string;
    destinationCity: string;
    itemId: string;
    skuId: string;
    itemTitle: string;
    category: string;
    orderType: 'RENT' | 'BUY';
    pricePaidInr: number;
    deliveryHotel?: string;
    nowMs?: number;
  }): Promise<PersonalBooking> {
    const nowMs = params.nowMs ?? Date.now();
    const city = params.destinationCity.trim().toUpperCase().replace(/\s+/g, '_');

    let trips = await this.listTrips(params.userSub);
    let trip = params.tripId
      ? trips.find((t) => t.tripId === params.tripId)
      : trips.find((t) => t.destinationCity === city);

    if (!trip) {
      const arrival = new Date(nowMs + 86400_000).toISOString().slice(0, 10);
      const departure = new Date(nowMs + 4 * 86400_000).toISOString().slice(0, 10);
      trip = await this.createTrip({
        userSub: params.userSub,
        destinationCity: city,
        arrivalDate: arrival,
        departureDate: departure,
        nowMs,
      });
    }

    const rider = CITY_RIDERS[city] ?? CITY_RIDERS.MANALI!;
    const bookingId = `ORD-${nowMs.toString(36).slice(-5).toUpperCase()}`;
    const booking: PersonalBooking = {
      bookingId,
      userSub: params.userSub,
      tripId: trip.tripId,
      tripTitle: trip.tripTitle,
      destinationCity: trip.destinationCity,
      itemId: params.itemId,
      skuId: params.skuId,
      itemTitle: params.itemTitle,
      category: params.category,
      orderType: params.orderType,
      pricePaidInr: params.pricePaidInr,
      sanitizationFeeInr: params.orderType === 'RENT' ? 35 : 0,
      deliveryHotel: params.deliveryHotel?.trim() || rider.hotel,
      trackingStage: 'PACKED_SANITIZED',
      etaMinutes: 35,
      riderName: rider.name,
      riderPhone: rider.phone,
      riderVehicle: rider.vehicle,
      messages: [
        {
          sender: 'RIDER',
          text: `Namaste! I am ${rider.name}, your delivery partner for ${params.itemTitle}. Your item is freshly steam-sanitized and ready for drop-off at ${params.deliveryHotel?.trim() || rider.hotel}.`,
          timestampIso: new Date(nowMs).toISOString(),
        },
      ],
      reviewed: false,
      createdAtMs: nowMs,
    };

    await this.store.put(TableNames.activeZoneOrders, {
      PK: userPk(params.userSub),
      SK: `BOOKING#${bookingId}`,
      ...booking,
    });
    return booking;
  }

  async advanceTracking(userSub: string, bookingId: string): Promise<PersonalBooking> {
    const existing = (await this.store.get(TableNames.activeZoneOrders, {
      PK: userPk(userSub),
      SK: `BOOKING#${bookingId}`,
    })) as unknown as PersonalBooking | undefined;
    if (!existing) throw new Error('Order not found.');

    const idx = STAGE_ORDER.indexOf(existing.trackingStage);
    const nextStage = STAGE_ORDER[Math.min(STAGE_ORDER.length - 1, idx + 1)]!;
    const nextEta =
      nextStage === 'DELIVERED' ? 0 : nextStage === 'OUT_FOR_DELIVERY' ? 14 : 30;

    const statusNote =
      nextStage === 'OUT_FOR_DELIVERY'
        ? `Update: I am on the way now (~14 min away) on ${existing.riderVehicle}.`
        : nextStage === 'DELIVERED'
          ? `Delivered! Handed over at ${existing.deliveryHotel}. Have a warm and safe trip!`
          : `Item packed and verified at our local ${existing.destinationCity.replace('_', ' ')} hub.`;

    const updated: PersonalBooking = {
      ...existing,
      trackingStage: nextStage,
      etaMinutes: nextEta,
      messages: [
        ...existing.messages,
        { sender: 'RIDER', text: statusNote, timestampIso: new Date().toISOString() },
      ],
    };

    await this.store.put(TableNames.activeZoneOrders, {
      PK: userPk(userSub),
      SK: `BOOKING#${bookingId}`,
      ...updated,
    });
    return updated;
  }

  async sendMessageToRider(userSub: string, bookingId: string, text: string): Promise<PersonalBooking> {
    const existing = (await this.store.get(TableNames.activeZoneOrders, {
      PK: userPk(userSub),
      SK: `BOOKING#${bookingId}`,
    })) as unknown as PersonalBooking | undefined;
    if (!existing) throw new Error('Order not found.');

    const nowIso = new Date().toISOString();
    const lower = text.toLowerCase();
    let reply = `Got it! I'll coordinate this for your ${existing.itemTitle} delivery at ${existing.deliveryHotel}. Call me anytime at ${existing.riderPhone}.`;
    if (lower.includes('fog') || lower.includes('delay') || lower.includes('late') || lower.includes('shift')) {
      reply = `No problem at all — I have shifted your hotel delivery slot by +45 minutes for the winter fog delay. Stay safe on the road!`;
    } else if (lower.includes('reception') || lower.includes('lobby') || lower.includes('desk')) {
      reply = `Sure! I will hand it over safely at ${existing.deliveryHotel} with your booking ID ${existing.bookingId} and send you a confirmation.`;
    } else if (lower.includes('where') || lower.includes('eta') || lower.includes('time')) {
      reply =
        existing.trackingStage === 'DELIVERED'
          ? `Your order has already been delivered to ${existing.deliveryHotel}.`
          : `I am currently ${existing.etaMinutes} minutes away from ${existing.deliveryHotel}.`;
    }

    const updated: PersonalBooking = {
      ...existing,
      messages: [
        ...existing.messages,
        { sender: 'USER', text, timestampIso: nowIso },
        { sender: 'RIDER', text: reply, timestampIso: new Date(Date.now() + 1000).toISOString() },
      ],
    };

    await this.store.put(TableNames.activeZoneOrders, {
      PK: userPk(userSub),
      SK: `BOOKING#${bookingId}`,
      ...updated,
    });
    return updated;
  }

  async markBookingReviewed(userSub: string, bookingId: string): Promise<PersonalBooking> {
    const existing = (await this.store.get(TableNames.activeZoneOrders, {
      PK: userPk(userSub),
      SK: `BOOKING#${bookingId}`,
    })) as unknown as PersonalBooking | undefined;
    if (!existing) throw new Error('Order not found.');

    const updated: PersonalBooking = { ...existing, reviewed: true };
    await this.store.put(TableNames.activeZoneOrders, {
      PK: userPk(userSub),
      SK: `BOOKING#${bookingId}`,
      ...updated,
    });
    return updated;
  }
}
