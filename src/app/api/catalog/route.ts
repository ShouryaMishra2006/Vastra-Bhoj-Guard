import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getServerSession } from '@/server/auth/session';
import { DomainError } from '@/server/domain/errors';
import type { AgeGroup, ClimateProfile } from '@/server/domain/types';
import { getServerContainer } from '@/server/runtime';

const ReviewSchema = z.object({
  itemId: z.string().min(2),
  cityId: z.string().min(2),
  rating: z.number().min(1).max(5),
  comment: z.string().min(4).max(500),
  climateExperienced: z.enum(['SUBZERO_FOG_WINDY', 'MILD_WINTER_DRY', 'RAIN_CHILL']).default('SUBZERO_FOG_WINDY'),
  idempotencyKey: z.string().optional(),
});

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get('mode') || 'general';
  const climateProfile = (searchParams.get('climate') || 'SUBZERO_FOG_WINDY') as ClimateProfile;
  const ageGroupParam = searchParams.get('ageGroup');
  const ageGroup = ageGroupParam && ageGroupParam !== 'ANY' ? (ageGroupParam as AgeGroup) : undefined;
  const cityId = (searchParams.get('cityId') || 'MANALI').toUpperCase();
  const minPrice = searchParams.get('minPrice') ? Number(searchParams.get('minPrice')) : undefined;
  const maxPrice = searchParams.get('maxPrice') ? Number(searchParams.get('maxPrice')) : undefined;
  const keyword = searchParams.get('q') || '';
  const itemId = searchParams.get('itemId') || undefined;

  const container = await getServerContainer();

  if (mode === 'search' || keyword.trim().length > 0) {
    const search = await container.catalogRepo.searchByKeyword(keyword, {
      minPriceInr: minPrice,
      maxPriceInr: maxPrice,
    });
    const reviews = await container.catalogRepo.listReviews({ cityId, itemId });
    return NextResponse.json({
      mode: 'keyword_inverted_index',
      items: search.items,
      queriedPartitions: search.queriedPartitions,
      reviews,
    });
  }

  if (mode === 'city') {
    const items = await container.catalogRepo.queryCityCatalog({
      climateProfile,
      cityId,
      ageGroup,
      minPriceInr: minPrice,
      maxPriceInr: maxPrice,
    });
    const reviews = await container.catalogRepo.listReviews({ cityId, itemId });
    return NextResponse.json({ mode: 'city_popularity', items, reviews });
  }

  const items = await container.catalogRepo.queryGeneralCatalog({
    climateProfile,
    ageGroup,
    minPriceInr: minPrice,
    maxPriceInr: maxPrice,
  });
  const reviews = await container.catalogRepo.listReviews({ cityId, itemId });
  return NextResponse.json({ mode: 'general_climate', items, reviews });
}

export async function POST(req: Request) {
  try {
    const session = (await getServerSession()) ?? {
      userSub: 'demo-traveler-sub',
      email: 'aarav@fogshield.in',
      name: 'Aarav Verma',
    };
    const parsed = ReviewSchema.parse(await req.json());
    const container = await getServerContainer();
    const nowMs = Date.now();

    const review = await container.catalogRepo.addReview(
      {
        reviewId: `REV-${nowMs}`,
        itemId: parsed.itemId,
        cityId: parsed.cityId.toUpperCase(),
        userSub: session.userSub,
        authorName: session.name,
        rating: parsed.rating,
        comment: parsed.comment,
        climateExperienced: parsed.climateExperienced,
        createdAtMs: nowMs,
      },
      parsed.idempotencyKey ?? `${session.userSub}:${parsed.itemId}:${nowMs}`,
    );

    return NextResponse.json({ ok: true, review }, { status: 201 });
  } catch (err) {
    if (err instanceof DomainError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
    }
    const message = err instanceof Error ? err.message : 'Review submission failed';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
