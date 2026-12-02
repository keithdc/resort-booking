/**
 * @file apps/web/src/app/properties/[slug]/stays/[staySlug]/book/page.tsx
 * @feature houses
 * @dependencies CheckoutPage
 */

import type { Metadata } from 'next';
import { CheckoutPage } from '@/features/houses';
import { fetchHouse } from '@/features/property/services/property-api';
import { noIndexMetadata } from '@/shared/seo/metadata';
import { orNotFound } from '@/shared/services/or-not-found';
import { parsePromoParam } from '@/shared/utils/offers';
import { stayQueryFromRecord, withDefaultStay } from '@/shared/utils/stay-query';

export const dynamic = 'force-dynamic';

interface BookPageProps {
  params: Promise<{ slug: string; staySlug: string }>;
  searchParams: Promise<{
    checkIn?: string;
    checkOut?: string;
    nights?: string;
    guestCount?: string;
    promo?: string | string[];
  }>;
}

/**
 * The checkout is private to the guest and depends on their dates: never indexed. An unknown stay is a real 404.
 */
export async function generateMetadata({ params }: Pick<BookPageProps, 'params'>): Promise<Metadata> {
  const { slug, staySlug } = await params;
  const house = await orNotFound(fetchHouse(slug, staySlug));
  return noIndexMetadata(`Book ${house.name}`, false);
}

/**
 * Checkout route (`/properties/:slug/stays/:staySlug/book`), reached from "Reserve" on a phone.
 */
export default async function BookRoute({ params, searchParams }: BookPageProps): Promise<React.JSX.Element> {
  const { slug, staySlug } = await params;
  const query = await searchParams;
  return (
    <CheckoutPage
      propertySlug={slug}
      houseSlug={staySlug}
      stay={withDefaultStay(stayQueryFromRecord(query))}
      promoCode={parsePromoParam(query.promo)}
    />
  );
}
