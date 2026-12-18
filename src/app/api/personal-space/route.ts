import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getServerSession } from '@/server/auth/session';
import { PersonalSpaceRepository } from '@/server/repositories/personal-space-repo';
import { getServerContainer } from '@/server/runtime';

const ActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('CREATE_TRIP'),
    destinationCity: z.string().min(2).max(40),
    arrivalDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    departureDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    tripTitle: z.string().max(100).optional(),
  }),
  z.object({
    action: z.literal('COMPLETE_TRIP'),
    tripId: z.string().min(3),
  }),
  z.object({
    action: z.literal('BOOK_ITEM'),
    tripId: z.string().optional(),
    destinationCity: z.string().min(2),
    itemId: z.string().min(2),
    skuId: z.string().min(2),
    itemTitle: z.string().min(2),
    category: z.string().default('OUTERWEAR'),
    orderType: z.enum(['RENT', 'BUY']),
    pricePaidInr: z.number().min(1),
    deliveryHotel: z.string().max(120).optional(),
  }),
  z.object({
    action: z.literal('ADVANCE_TRACKING'),
    bookingId: z.string().min(3),
  }),
  z.object({
    action: z.literal('MESSAGE_RIDER'),
    bookingId: z.string().min(3),
    text: z.string().min(1).max(400),
  }),
  z.object({
    action: z.literal('MARK_REVIEWED'),
    bookingId: z.string().min(3),
  }),
]);

async function resolveUserSub(): Promise<string> {
  const session = await getServerSession();
  return session?.userSub ?? 'demo-traveler-sub';
}

export async function GET() {
  const userSub = await resolveUserSub();
  const container = await getServerContainer();
  const repo = new PersonalSpaceRepository(container.store);

  let trips = await repo.listTrips(userSub);
  if (trips.length === 0) {
    const now = Date.now();
    const seededTrip = await repo.createTrip({
      userSub,
      destinationCity: 'MANALI',
      arrivalDate: new Date(now + 2 * 86400_000).toISOString().slice(0, 10),
      departureDate: new Date(now + 6 * 86400_000).toISOString().slice(0, 10),
      tripTitle: 'Manali December Snow Trip',
      nowMs: now,
    });
    trips = [seededTrip];
  }

  const bookings = await repo.listBookings(userSub);
  return NextResponse.json({ ok: true, trips, bookings });
}

export async function POST(req: Request) {
  try {
    const userSub = await resolveUserSub();
    const parsed = ActionSchema.parse(await req.json());
    const container = await getServerContainer();
    const repo = new PersonalSpaceRepository(container.store);

    if (parsed.action === 'CREATE_TRIP') {
      const trip = await repo.createTrip({
        userSub,
        destinationCity: parsed.destinationCity,
        arrivalDate: parsed.arrivalDate,
        departureDate: parsed.departureDate,
        tripTitle: parsed.tripTitle,
      });
      return NextResponse.json({ ok: true, trip }, { status: 201 });
    }

    if (parsed.action === 'COMPLETE_TRIP') {
      const trip = await repo.completeTrip(userSub, parsed.tripId);
      return NextResponse.json({ ok: true, trip });
    }

    if (parsed.action === 'BOOK_ITEM') {
      const booking = await repo.createBooking({
        userSub,
        tripId: parsed.tripId,
        destinationCity: parsed.destinationCity,
        itemId: parsed.itemId,
        skuId: parsed.skuId,
        itemTitle: parsed.itemTitle,
        category: parsed.category,
        orderType: parsed.orderType,
        pricePaidInr: parsed.pricePaidInr,
        deliveryHotel: parsed.deliveryHotel,
      });
      return NextResponse.json({ ok: true, booking }, { status: 201 });
    }

    if (parsed.action === 'ADVANCE_TRACKING') {
      const booking = await repo.advanceTracking(userSub, parsed.bookingId);
      return NextResponse.json({ ok: true, booking });
    }

    if (parsed.action === 'MESSAGE_RIDER') {
      const booking = await repo.sendMessageToRider(userSub, parsed.bookingId, parsed.text);
      return NextResponse.json({ ok: true, booking });
    }

    const booking = await repo.markBookingReviewed(userSub, parsed.bookingId);
    return NextResponse.json({ ok: true, booking });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: err.errors.map((e) => e.message).join('; ') }, { status: 400 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to update personal space.' },
      { status: 400 },
    );
  }
}
