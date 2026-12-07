import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../opencalory-db';
import {
  flushPendingMutationsForTests,
  isSyncFresh,
  markRestored,
  setCloudSyncEnabledForTests,
  syncWithCentralDb,
} from '../cloud-sync';
import {
  applyTableMutation,
  ensureServerSchema,
  getAllCentralTables,
  resetServerDbForTests,
  syncCentralTables,
} from '../server-db';
import { GET as syncGetRoute, POST as syncPostRoute } from '@/app/api/db/sync/route';
import { setUserLocalOnly } from '@/lib/config/local-only';
import { useLoggerStore } from '@/stores/logger-store';
import type { FoodLogEntry } from '@/types/nutrition';

const DIRTY_SYNC_KEY = 'opencalory_dirty_sync';
const OLD_CREATED_AT = 1700000000000;

const makeLog = (id: string): FoodLogEntry => ({
  id,
  date: '2026-11-15',
  mealSlot: 'lunch',
  foodId: 'staple:oats',
  name: 'Oats',
  source: 'staple',
  amount: 50,
  unit: 'g',
  nutritionSnapshot: { calories: 190, protein: 6.5, carbs: 33, fat: 3.5, fiber: 5, micros: {} },
  createdAt: OLD_CREATED_AT,
});

function routeFetchToSyncApi(onGet?: () => Promise<void>) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input: RequestInfo | URL, init?: RequestInit) => {
    if ((init?.method ?? 'GET') === 'GET') {
      if (onGet) {
        await onGet();
      }

      return syncGetRoute();
    }

    return syncPostRoute(new Request('http://localhost/api/db/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: init?.body as string,
    }));
  });
}

async function localLogIds(): Promise<string[]> {
  return (await db.foodLogs.toArray()).map((l) => l.id).sort();
}

describe('cloud sync data-loss guards', () => {
  beforeEach(async () => {
    useLoggerStore.setState({ syncAuthLocked: false });
    resetServerDbForTests();
    await ensureServerSchema();
    await db.delete();
    await db.open();
    localStorage.clear();
    setUserLocalOnly(false);
    setCloudSyncEnabledForTests(true);
  });

  afterEach(() => {
    setUserLocalOnly(false);
    setCloudSyncEnabledForTests(false);
    vi.restoreAllMocks();
    resetServerDbForTests();
  });

  it('keeps entries logged in Local-Only mode when sync is turned back on', async () => {
    routeFetchToSyncApi();
    await syncWithCentralDb(db);

    setUserLocalOnly(true);
    await db.foodLogs.put(makeLog('offline-1'));
    await flushPendingMutationsForTests();
    expect((await getAllCentralTables()).counts.foodLogs).toBe(0);

    setUserLocalOnly(false);
    await syncWithCentralDb(db);

    expect(await localLogIds()).toEqual(['offline-1']);
    expect((await getAllCentralTables()).tables.foodLogs.map((l) => l.id)).toEqual(['offline-1']);
  });

  it('does not wipe an entry written while a sync request is in flight', async () => {
    routeFetchToSyncApi();
    await syncWithCentralDb(db);

    vi.restoreAllMocks();
    routeFetchToSyncApi(async () => {
      await db.foodLogs.put(makeLog('mid-sync-1'));
    });
    await syncWithCentralDb(db);

    expect(await localLogIds()).toEqual(['mid-sync-1']);
    expect(localStorage.getItem(DIRTY_SYNC_KEY)).toBe('1');
    expect(isSyncFresh()).toBe(false);
  });

  it('reports a fresh sync only after a clean, applied sync', async () => {
    routeFetchToSyncApi();
    localStorage.setItem(DIRTY_SYNC_KEY, '1');
    expect(isSyncFresh()).toBe(false);

    await syncWithCentralDb(db);
    expect(isSyncFresh()).toBe(true);

    localStorage.setItem(DIRTY_SYNC_KEY, '1');
    expect(isSyncFresh()).toBe(false);
  });

  it('keeps an undo-restored record when merging against its delete tombstone', async () => {
    const log = makeLog('restored-1');
    await applyTableMutation({ table: 'foodLogs', op: 'put', values: [log] });
    await applyTableMutation({ table: 'foodLogs', op: 'delete', keys: [log.id], deletedAt: Date.now() });

    await syncCentralTables({ foodLogs: [log] }, 'merge');
    expect((await getAllCentralTables()).counts.foodLogs).toBe(0);

    await syncCentralTables({ foodLogs: [markRestored(log)] }, 'merge');
    expect((await getAllCentralTables()).tables.foodLogs.map((l) => l.id)).toEqual(['restored-1']);
  });
});
