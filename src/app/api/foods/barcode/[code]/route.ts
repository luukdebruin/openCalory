import { NextRequest, NextResponse } from 'next/server';
import { normalizeBarcode } from '@/lib/foods/dedup';
import { BarcodeProvidersDownError, lookupBarcodeLiveProviders } from '@/lib/foods/live-providers';
import { lookupServerCatalogBarcode } from '@/lib/foods/server-catalog';

export const runtime = 'nodejs';

const UPSTREAM_DOWN = 'upstream-down' as const;
const RETRY_AFTER_SECONDS = '30';

async function lookupLive(code: string, signal: AbortSignal) {
  try {
    return await lookupBarcodeLiveProviders(code, { signal });
  } catch (err) {
    if (err instanceof BarcodeProvidersDownError) {
      return UPSTREAM_DOWN;
    }
    throw err;
  }
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ code: string }> | { code: string } }
): Promise<NextResponse> {
  const resolvedParams =
    context.params instanceof Promise ? await context.params : context.params;
  const rawCode = (resolvedParams?.code ?? '').trim();

  const normalized = normalizeBarcode(rawCode);
  const rawDigits = rawCode.replace(/\D+/g, '');
  if (!normalized && (rawDigits.length < 8 || rawDigits.length > 14)) {
    return NextResponse.json(
      {
        status: 'invalid',
        error: 'Invalid barcode format. Expected 8 to 14 numeric digits.',
        barcode: rawCode,
      },
      { status: 400 }
    );
  }

  const catalogHit = await lookupServerCatalogBarcode(rawCode);
  if (catalogHit) {
    return NextResponse.json(
      {
        status: 'hit',
        item: catalogHit,
        source: 'catalog' as const,
      },
      {
        status: 200,
        headers: {
          'Cache-Control': 'public, max-age=3600',
        },
      }
    );
  }

  const { searchParams } = new URL(request.url);
  const offlineParam = (searchParams.get('offline') ?? '0').trim().toLowerCase();
  const isOffline = offlineParam === '1' || offlineParam === 'true';

  if (!isOffline) {
    const liveHit = await lookupLive(rawCode, request.signal);
    if (liveHit === UPSTREAM_DOWN) {
      return NextResponse.json(
        {
          status: 'unavailable',
          barcode: normalized ?? rawDigits,
        },
        {
          status: 503,
          headers: {
            'Cache-Control': 'no-store',
            'Retry-After': RETRY_AFTER_SECONDS,
          },
        }
      );
    }
    if (liveHit) {
      return NextResponse.json(
        {
          status: 'hit',
          item: liveHit,
          source: 'live' as const,
        },
        {
          status: 200,
          headers: {
            'Cache-Control': 'public, max-age=1800',
          },
        }
      );
    }
  }

  return NextResponse.json(
    {
      status: 'missing',
      barcode: normalized ?? rawDigits,
    },
    {
      status: 404,
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
