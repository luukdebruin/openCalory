"use client";

import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useLiveQuery } from 'dexie-react-hooks';
import { EASE_EXPRESSIVE, isTestEnvironment, triggerHaptic } from '@/lib/motion';
import {
  ArrowDown,
  ArrowLeft,
  CalendarDays,
  Globe,
  Loader2,
  Pin,
  Rocket,
  ScanBarcode,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { db, generateId } from '@/lib/db/opencalory-db';
import { formatPortionUnit, getServingOptionsForFood, scaleFoodByOption } from '@/lib/nutrition/scaling';
import { resolveNewMealSlot } from '@/lib/nutrition/meal-category';
import { resolveGoalsForDate } from '@/lib/nutrition/goals';
import { MealCategorySelect } from '@/components/log/diary-entries-view';
import { getTodayIsoDate, useLoggerStore, type LogSheetType } from '@/stores/logger-store';
import { isOnlineFoodSearchAllowed, useLocalOnlyConfig } from '@/lib/config/local-only';
import { useFocusTrap } from '@/hooks/use-focus-trap';
import { filterStaples } from '@/lib/foods/staples-search';
import {
  initClientCatalog,
  getCatalogSyncState,
  subscribeCatalogSync,
  searchClientCatalog,
  resolveClientLegacyIds,
  type CatalogSyncState,
} from '@/lib/foods/client-catalog';
import { deduplicateSearchResults } from '@/lib/foods/dedup';
import {
  computeRecentEntries,
  computeFrequentEntries,
  computePinnedEntries,
  togglePinEntry,
  searchCustomRecipes,
  recipeToFoodItem,
  type SearchableEntry,
} from '@/lib/foods/search-history';
import { FoodRowSkeleton } from '@/components/ui/skeleton';
import { FoodSearchRow } from './food-search/food-search-row';
import { FoodPortionPanel } from './food-search/food-portion-panel';
import { FoodStagedTray } from './food-search/food-staged-tray';
import { FoodFavoritesStrip } from './food-search/food-favorites-strip';
import { foodEmoji } from './food-search/food-emoji';
import { entryKey, resolveDefaultFoodSelection, resolveDefaultServing } from './food-search/food-search-utils';
import type { CustomRecipe, FoodItem, FoodLogEntry, FoodServingOption, PinnedFood } from '@/types/nutrition';

const onlineQueryCache = new Map<string, FoodItem[]>();
const EMPTY_LEGACY_FOODS_MAP = new Map<string, FoodItem>();
const EMPTY_LEGACY_ALIAS_MAP = new Map<string, string>();
const MAX_HISTORY_LOGS = 500;
const HISTORY_LIMIT = 25;
const FREQUENT_WINDOW_DAYS = 60;
const PICKS_LIMIT = 8;
const PICK_WINDOW_HOURS = 1;
const HOURS_PER_DAY = 24;
const FAVORITES_LIMIT = 12;
const BASKET_PREVIEW_COUNT = 2;

const LOGGER_TABS: ReadonlyArray<{ id: LogSheetType; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'barcode', label: 'Scan', icon: ScanBarcode },
  { id: 'search', label: 'Search', icon: Search },
  { id: 'ai-scan', label: 'AI', icon: Sparkles },
  { id: 'quick-add', label: 'Quick Add', icon: Rocket },
];

export function clearOnlineSearchCache(): void {
  onlineQueryCache.clear();
}

export interface FoodSearchDrawerProps {
  open: boolean;
  date?: string;
  mealSlot?: string;
  onClose: () => void;
  searchDebounceMs?: number;
}

function isNearHour(timestamp: number | undefined, hour: number): boolean {
  if (!timestamp) {
    return false;
  }
  const diff = Math.abs(new Date(timestamp).getHours() - hour);
  return Math.min(diff, HOURS_PER_DAY - diff) <= PICK_WINDOW_HOURS;
}

/** 15 -> "3 PM" */
function formatHourLabel(hour: number): string {
  return new Date(2000, 0, 1, hour).toLocaleTimeString('en-US', { hour: 'numeric' });
}

/** "2026-11-20" -> "Nov 20" */
function formatShortDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function sumCalories(entries: FoodLogEntry[] | undefined): number {
  return (entries ?? []).reduce((sum, item) => sum + (Number(item.nutritionSnapshot.calories) || 0), 0);
}

function makeFoodLogEntry(params: {
  date: string;
  mealSlot: string;
  food: FoodItem;
  recipe?: CustomRecipe | null;
  amount: number;
  unit: string;
  option?: FoodServingOption;
}): FoodLogEntry {
  const scaled = scaleFoodByOption(params.food, params.amount, params.option);
  return {
    id: generateId(),
    date: params.date,
    mealSlot: resolveNewMealSlot(params.mealSlot),
    foodId: params.recipe ? `recipe:${params.recipe.id}` : params.food.id,
    name: params.recipe ? params.recipe.name : params.food.name,
    source: params.recipe ? 'recipe' : params.food.source,
    amount: params.amount,
    unit: params.unit,
    nutritionSnapshot: { ...scaled.macros, micros: scaled.micros },
    createdAt: Date.now(),
  };
}

function FoodSearchContent({
  date,
  mealSlot,
  onClose,
  searchDebounceMs,
}: Omit<FoodSearchDrawerProps, 'open'>) {
  const storeDate = useLoggerStore((s) => s.activeDate);
  const storeMealSlot = useLoggerStore((s) => s.activeMealSlot);
  const searchInitialQuery = useLoggerStore((s) => s.searchInitialQuery);
  const setSearchInitialQuery = useLoggerStore((s) => s.setSearchInitialQuery);
  const showUndoToast = useLoggerStore((s) => s.showUndoToast);
  const openSheet = useLoggerStore((s) => s.openSheet);
  const foodBasket = useLoggerStore((s) => s.foodBasket);
  const addToBasket = useLoggerStore((s) => s.addToBasket);
  const removeFromBasket = useLoggerStore((s) => s.removeFromBasket);
  const clearBasket = useLoggerStore((s) => s.clearBasket);
  const { isLocalOnly, allowOnlineFoodSearch } = useLocalOnlyConfig();
  const onlineSearchEnabled = !isLocalOnly || allowOnlineFoodSearch;

  const [logDate, setLogDate] = useState(() => date ?? storeDate);
  const [selectedMealSlot, setSelectedMealSlot] = useState<string>(() => mealSlot ?? storeMealSlot ?? 'log');
  const [query, setQuery] = useState(() => searchInitialQuery || '');
  const [nowHour] = useState(() => new Date().getHours());
  const [prefersFinePointer] = useState(
    () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: fine)').matches)
  );
  const [isBasketOpen, setIsBasketOpen] = useState(false);
  const [isWhenOpen, setIsWhenOpen] = useState(false);
  const [catalogSyncState, setCatalogSyncState] = useState<CatalogSyncState>(getCatalogSyncState);
  const [cachedFoods, setCachedFoods] = useState<FoodItem[]>([]);
  const [customRecipes, setCustomRecipes] = useState<CustomRecipe[]>([]);
  const [pinnedFoods, setPinnedFoods] = useState<PinnedFood[]>([]);
  const [historyLogs, setHistoryLogs] = useState<FoodLogEntry[]>([]);
  const [catalogResults, setCatalogResults] = useState<FoodItem[]>([]);
  const [catalogSettledQuery, setCatalogSettledQuery] = useState<string>('');
  const [resolvedLegacyFoodsState, setResolvedLegacyFoodsState] = useState<Map<string, FoodItem>>(() => new Map());
  const [legacyAliasMapState, setLegacyAliasMapState] = useState<Map<string, string>>(() => new Map());
  const [onlineResults, setOnlineResults] = useState<FoodItem[]>(() => {
    if (!isOnlineFoodSearchAllowed()) return [];
    const initKey = (searchInitialQuery || '').trim().toLowerCase();
    return initKey ? (onlineQueryCache.get(initKey) ?? []) : [];
  });
  const [isOnlineLoading, setIsOnlineLoading] = useState(false);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(sheetRef, true);

  const [selectedFood, setSelectedFood] = useState<FoodItem | null>(null);
  const [selectedRecipe, setSelectedRecipe] = useState<CustomRecipe | null>(null);
  const [selectedOptionId, setSelectedOptionId] = useState('');
  const [amount, setAmount] = useState('100');
  const [unit, setUnit] = useState('g');
  const [isLogging, setIsLogging] = useState(false);

  const dayLogs = useLiveQuery(() => db.foodLogs.where('date').equals(logDate).toArray(), [logDate]);
  const userGoals = useLiveQuery(() => db.userGoals.get('active'), []);

  const isMountedRef = useRef(true);
  const catalogAbortRef = useRef<AbortController | null>(null);
  const onlineAbortRef = useRef<AbortController | null>(null);
  const resultsContainerRef = useRef<HTMLDivElement | null>(null);
  const savedScrollTopRef = useRef(0);
  const logInFlightRef = useRef(false);
  const lastNormalizedQueryRef = useRef((searchInitialQuery || '').trim().toLowerCase());

  useEffect(() => {
    isMountedRef.current = true;
    initClientCatalog();
    const unsubscribe = subscribeCatalogSync((next) => {
      if (isMountedRef.current) setCatalogSyncState(next);
    });
    Promise.all([
      db.foodsCache.toArray(),
      db.customRecipes.toArray(),
      db.pinnedFoods.toArray(),
      db.foodLogs.orderBy('createdAt').reverse().limit(MAX_HISTORY_LOGS).toArray(),
    ])
      .then(([cached, recipes, pins, logs]) => {
        if (!isMountedRef.current) return;
        setCachedFoods(cached);
        setCustomRecipes(recipes);
        setPinnedFoods(pins);
        setHistoryLogs(logs);
      })
      .catch((err) => console.error('Failed to load local cache/history:', err));

    return () => {
      isMountedRef.current = false;
      unsubscribe();
      catalogAbortRef.current?.abort();
      onlineAbortRef.current?.abort();
    };
  }, []);

  const legacyCandidateIds = useMemo(() => {
    const ids = new Set<string>();
    for (const log of historyLogs) {
      const id = (log.foodId || '').trim();
      if (id && log.source !== 'recipe' && !id.startsWith('recipe:')) ids.add(id);
    }
    for (const pin of pinnedFoods) {
      if (pin.kind === 'food' && pin.refId) ids.add(pin.refId.trim());
    }
    return Array.from(ids);
  }, [historyLogs, pinnedFoods]);

  const legacyAliasMap = legacyCandidateIds.length === 0 ? EMPTY_LEGACY_ALIAS_MAP : legacyAliasMapState;
  const resolvedLegacyFoods = legacyCandidateIds.length === 0 ? EMPTY_LEGACY_FOODS_MAP : resolvedLegacyFoodsState;

  useEffect(() => {
    if (legacyCandidateIds.length === 0) return;
    let cancelled = false;
    resolveClientLegacyIds(legacyCandidateIds)
      .then((resolved) => {
        if (cancelled || !isMountedRef.current) return;
        const nextAlias = new Map<string, string>();
        const nextFoods = new Map<string, FoodItem>();
        for (const [legacyId, canonicalFood] of resolved.entries()) {
          if (canonicalFood?.id) {
            nextAlias.set(legacyId, canonicalFood.id);
            nextFoods.set(canonicalFood.id, canonicalFood);
          }
        }
        setLegacyAliasMapState(nextAlias);
        setResolvedLegacyFoodsState(nextFoods);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [legacyCandidateIds, catalogSyncState.status]);

  const runOnlineSearch = useCallback(async (trimmedQuery: string, normKey: string) => {
    if (!trimmedQuery || !normKey || !isOnlineFoodSearchAllowed()) return;
    onlineAbortRef.current?.abort();
    const ac = new AbortController();
    onlineAbortRef.current = ac;
    setIsOnlineLoading(true);
    setOnlineError(null);

    try {
      const params = new URLSearchParams({ q: trimmedQuery, online: '1', limit: '35' });
      const res = await fetch(`/api/foods/search?${params.toString()}`, { signal: ac.signal });
      if (ac.signal.aborted || !isMountedRef.current) return;
      if (!res.ok) {
        setOnlineError('Online search unavailable. Showing local & cached matches.');
        setIsOnlineLoading(false);
        return;
      }
      const data = (await res.json()) as { items?: FoodItem[]; partialError?: string };
      if (ac.signal.aborted || !isMountedRef.current) return;
      const items = Array.isArray(data?.items) ? data.items : [];
      onlineQueryCache.set(normKey, items);
      setOnlineResults(items);
      if (data?.partialError) setOnlineError(data.partialError);
      setIsOnlineLoading(false);
    } catch {
      if (ac.signal.aborted || !isMountedRef.current) return;
      setOnlineError('Online search unavailable. Showing local & cached matches.');
      setIsOnlineLoading(false);
    }
  }, []);

  const handleQueryChange = (val: string) => {
    setQuery(val);
    setHighlightedIndex(-1);
    if (!val && searchInitialQuery) setSearchInitialQuery('');
    onlineAbortRef.current?.abort();

    const normKey = val.trim().toLowerCase();
    if (normKey !== lastNormalizedQueryRef.current) {
      lastNormalizedQueryRef.current = normKey;
      savedScrollTopRef.current = 0;
      if (resultsContainerRef.current) resultsContainerRef.current.scrollTop = 0;
    }
    if (!normKey) {
      setCatalogResults([]);
      setCatalogSettledQuery('');
      setOnlineResults([]);
      setIsOnlineLoading(false);
      setOnlineError(null);
      return;
    }
    const cachedHit = onlineSearchEnabled ? onlineQueryCache.get(normKey) : undefined;
    setOnlineResults(cachedHit ?? []);
    setIsOnlineLoading(false);
    setOnlineError(null);
  };

  const effectiveDebounceMs = searchDebounceMs ?? (isTestEnvironment() ? 0 : 70);

  useEffect(() => {
    const trimmed = query.trim();
    const normKey = trimmed.toLowerCase();
    if (!trimmed) return;
    catalogAbortRef.current?.abort();
    const ac = new AbortController();
    catalogAbortRef.current = ac;

    const executeSearch = () => {
      if (ac.signal.aborted) return;
      searchClientCatalog(trimmed, { limit: 35, signal: ac.signal })
        .then((res) => {
          if (ac.signal.aborted || !isMountedRef.current) return;
          React.startTransition(() => {
            setCatalogResults(Array.isArray(res?.items) ? res.items : []);
            setCatalogSettledQuery(normKey);
          });
        })
        .catch(() => {
          if (ac.signal.aborted || !isMountedRef.current) return;
          React.startTransition(() => {
            setCatalogResults([]);
            setCatalogSettledQuery(normKey);
          });
        });
    };

    if (effectiveDebounceMs <= 0) {
      executeSearch();
      return () => ac.abort();
    }
    const timerId = window.setTimeout(executeSearch, effectiveDebounceMs);
    return () => {
      window.clearTimeout(timerId);
      ac.abort();
    };
  }, [query, catalogSyncState.status, effectiveDebounceMs]);

  const localMergedFoods = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const matchingCached = filterStaples(cachedFoods, trimmed, 30);
    const customCached = matchingCached.filter((f) => f.source === 'custom_food' || f.source === 'custom_barcode');
    const otherCached = matchingCached.filter((f) => f.source !== 'custom_food' && f.source !== 'custom_barcode');
    return deduplicateSearchResults([...customCached, ...catalogResults, ...otherCached], legacyAliasMap);
  }, [query, cachedFoods, catalogResults, legacyAliasMap]);

  useEffect(() => {
    const trimmed = query.trim();
    const normKey = trimmed.toLowerCase();
    if (
      !trimmed ||
      !onlineSearchEnabled ||
      catalogSettledQuery !== normKey ||
      onlineQueryCache.has(normKey) ||
      localMergedFoods.length >= 5 ||
      (typeof navigator !== 'undefined' && navigator.onLine === false)
    ) {
      return;
    }
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void runOnlineSearch(trimmed, normKey);
    });
    return () => {
      cancelled = true;
    };
  }, [query, catalogSettledQuery, localMergedFoods.length, onlineSearchEnabled, runOnlineSearch]);

  const historyFoodsById = useMemo(() => {
    const map = new Map<string, FoodItem>();
    for (const item of cachedFoods) map.set(item.id, item);
    for (const [id, item] of resolvedLegacyFoods.entries()) map.set(id, item);
    return map;
  }, [cachedFoods, resolvedLegacyFoods]);

  const recipesById = useMemo(() => new Map(customRecipes.map((r) => [r.id, r])), [customRecipes]);

  const pinnedIdSet = useMemo(() => {
    const set = new Set<string>();
    for (const p of pinnedFoods) {
      set.add(p.id);
      if (p.kind === 'food') {
        const canonical = legacyAliasMap.get(p.refId);
        if (canonical) set.add(`food:${canonical}`);
      }
    }
    return set;
  }, [pinnedFoods, legacyAliasMap]);

  const recentEntries = useMemo(
    () => computeRecentEntries(historyLogs, historyFoodsById, recipesById, HISTORY_LIMIT, legacyAliasMap),
    [historyLogs, historyFoodsById, recipesById, legacyAliasMap]
  );
  const frequentEntries = useMemo(
    () => computeFrequentEntries(historyLogs, historyFoodsById, recipesById, FREQUENT_WINDOW_DAYS, HISTORY_LIMIT, legacyAliasMap),
    [historyLogs, historyFoodsById, recipesById, legacyAliasMap]
  );
  const pinnedEntries = useMemo(
    () => computePinnedEntries(pinnedFoods, historyFoodsById, recipesById, historyLogs, legacyAliasMap),
    [pinnedFoods, historyFoodsById, recipesById, historyLogs, legacyAliasMap]
  );

  const lastPortionMap = useMemo(() => {
    const map = new Map<string, { lastAmount: number; lastUnit: string }>();
    for (const entry of recentEntries) {
      if (entry.lastAmount !== undefined && entry.lastUnit !== undefined) {
        map.set(entryKey(entry), { lastAmount: entry.lastAmount, lastUnit: entry.lastUnit });
      }
    }
    return map;
  }, [recentEntries]);

  // Foods usually logged around this hour, e.g. "3 PM Picks"
  const pickEntries = useMemo(() => {
    const nearNowLogs = historyLogs.filter((log) => isNearHour(log.createdAt, nowHour));
    return computeFrequentEntries(nearNowLogs, historyFoodsById, recipesById, FREQUENT_WINDOW_DAYS, PICKS_LIMIT, legacyAliasMap)
      .map((entry) => ({ ...entry, ...(lastPortionMap.get(entryKey(entry)) ?? {}) }));
  }, [historyLogs, historyFoodsById, recipesById, legacyAliasMap, lastPortionMap, nowHour]);

  const favoriteEntries = useMemo(() => {
    const seen = new Set<string>();
    const merged: SearchableEntry[] = [];
    for (const entry of [...pinnedEntries, ...frequentEntries]) {
      const key = entryKey(entry);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push({ ...entry, ...(lastPortionMap.get(key) ?? {}) });
    }
    return merged.slice(0, FAVORITES_LIMIT);
  }, [pinnedEntries, frequentEntries, lastPortionMap]);

  const displayedEntries = useMemo((): SearchableEntry[] => {
    const trimmed = query.trim();
    if (!trimmed) {
      const pickKeys = new Set(pickEntries.map(entryKey));
      const seenFoodIds = new Set(recentEntries.filter((r) => r.kind === 'food').map((r) => r.food.id));
      const fallbackLocal = deduplicateSearchResults(cachedFoods, legacyAliasMap)
        .filter((f) => !seenFoodIds.has(f.id) && !seenFoodIds.has(legacyAliasMap.get(f.id) ?? f.id))
        .slice(0, 40)
        .map((food) => ({ kind: 'food' as const, food }));
      const rest = [...recentEntries, ...fallbackLocal].filter((entry) => !pickKeys.has(entryKey(entry)));
      return [...pickEntries, ...rest].slice(0, 40);
    }

    const matchingRecipes = searchCustomRecipes(customRecipes, trimmed, 12);
    const combinedFoods = deduplicateSearchResults(
      [...localMergedFoods, ...(onlineSearchEnabled ? onlineResults : [])],
      legacyAliasMap
    ).slice(0, 48);

    return [
      ...matchingRecipes.map((recipe) => ({ kind: 'recipe' as const, recipe, ...(lastPortionMap.get(`recipe:${recipe.id}`) ?? {}) })),
      ...combinedFoods.map((food) => ({ kind: 'food' as const, food, ...(lastPortionMap.get(`food:${food.id}`) ?? {}) })),
    ];
  }, [
    query, pickEntries, recentEntries, cachedFoods,
    customRecipes, localMergedFoods, onlineResults, onlineSearchEnabled, legacyAliasMap, lastPortionMap,
  ]);

  const servingOptions = useMemo(() => (selectedFood ? getServingOptionsForFood(selectedFood) : []), [selectedFood]);
  const activeServingOption = useMemo(
    () => servingOptions.find((o) => o.id === selectedOptionId) ?? servingOptions[0],
    [servingOptions, selectedOptionId]
  );

  const handleSelectServingOption = useCallback((opt: FoodServingOption) => {
    setSelectedOptionId(opt.id);
    const nextAmount = opt.defaultAmount ?? (opt.unit === 'g' || opt.unit === 'ml' ? 100 : 1);
    setAmount(String(nextAmount));
    setUnit(formatPortionUnit(nextAmount, opt.unit));
  }, []);

  const handleSelectEntry = useCallback((entry: SearchableEntry) => {
    const targetFood = entry.kind === 'recipe' ? recipeToFoodItem(entry.recipe) : entry.food;
    const { option, amount: initialAmount, unit: initialUnit } = resolveDefaultFoodSelection(
      targetFood,
      entry.lastAmount,
      entry.lastUnit
    );
    if (resultsContainerRef.current) savedScrollTopRef.current = resultsContainerRef.current.scrollTop;
    triggerHaptic(8);
    setSelectedRecipe(entry.kind === 'recipe' ? entry.recipe : null);
    setSelectedFood(targetFood);
    setSelectedOptionId(option?.id ?? '');
    setAmount(String(initialAmount));
    setUnit(initialUnit);
  }, []);

  const handleBackToResults = useCallback(() => {
    triggerHaptic(6);
    setSelectedFood(null);
    setSelectedRecipe(null);
  }, []);

  useLayoutEffect(() => {
    if (!selectedFood && resultsContainerRef.current) {
      resultsContainerRef.current.scrollTop = savedScrollTopRef.current;
    }
  }, [selectedFood]);

  const handleAmountChange = (val: string) => {
    setAmount(val);
    if (activeServingOption && activeServingOption.unit !== 'g' && activeServingOption.unit !== 'ml') {
      const parsed = parseFloat(val);
      if (Number.isFinite(parsed) && parsed > 0) setUnit(formatPortionUnit(parsed, activeServingOption.unit));
    }
  };

  const parsedAmount = Math.max(0, parseFloat(amount) || 0);
  const scaledNutrition = useMemo(
    () => (selectedFood ? scaleFoodByOption(selectedFood, parsedAmount, activeServingOption) : null),
    [selectedFood, parsedAmount, activeServingOption]
  );

  const buildCurrentLogEntry = (): FoodLogEntry | null => {
    if (!selectedFood || parsedAmount <= 0) return null;
    return makeFoodLogEntry({
      date: logDate,
      mealSlot: selectedMealSlot,
      food: selectedFood,
      recipe: selectedRecipe,
      amount: parsedAmount,
      unit: formatPortionUnit(parsedAmount, activeServingOption?.unit || unit.trim() || 'g'),
      option: activeServingOption,
    });
  };

  // Logs everything at once with the header's date and meal, then closes the sheet.
  const commitEntries = async (entries: FoodLogEntry[]) => {
    if (entries.length === 0 || isLogging) return;
    setIsLogging(true);
    try {
      const now = Date.now();
      const commitMealSlot = resolveNewMealSlot(selectedMealSlot);
      const toCommit = entries.map((item, idx) => ({ ...item, date: logDate, mealSlot: commitMealSlot, createdAt: now + idx }));
      const committedIds = toCommit.map((item) => item.id);
      await db.foodLogs.bulkAdd(toCommit);
      showUndoToast({
        message: toCommit.length === 1 ? `Logged ${toCommit[0].name}` : `Logged ${toCommit.length} items`,
        onUndo: async () => {
          await db.foodLogs.bulkDelete(committedIds);
        },
      });
      triggerHaptic(12);
      clearBasket();
      if (searchInitialQuery) setSearchInitialQuery('');
      onClose();
    } catch (err) {
      console.error('Failed to log food:', err);
    } finally {
      setIsLogging(false);
    }
  };

  const handleLogFood = async () => {
    if (!selectedFood || isLogging || logInFlightRef.current) {
      return;
    }

    const entry = buildCurrentLogEntry();
    if (!entry) {
      return;
    }

    logInFlightRef.current = true;
    try {
      if (!selectedRecipe) {
        await db.foodsCache.put(selectedFood);
      }
    } catch (err) {
      console.error('Failed to cache food:', err);
    }

    try {
      await commitEntries([...foodBasket, entry]);
    } finally {
      logInFlightRef.current = false;
    }
  };

  const handleStageAndAddAnother = () => {
    const entry = buildCurrentLogEntry();
    if (!entry || !selectedFood) return;
    if (!selectedRecipe) void db.foodsCache.put(selectedFood);
    addToBasket(entry);
    triggerHaptic(8);
    setSelectedFood(null);
    setSelectedRecipe(null);
  };

  const handleAddToBasket = useCallback(
    (entry: SearchableEntry) => {
      const serving = resolveDefaultServing(entry);
      addToBasket(
        makeFoodLogEntry({
          date: logDate,
          mealSlot: selectedMealSlot,
          food: serving.food,
          recipe: entry.kind === 'recipe' ? entry.recipe : null,
          amount: serving.amount,
          unit: serving.unit,
          option: serving.option,
        })
      );
      if (entry.kind === 'food') void db.foodsCache.put(entry.food);
      triggerHaptic(10);
    },
    [logDate, selectedMealSlot, addToBasket]
  );

  const handleTogglePin = async (entry: SearchableEntry) => {
    const refId = entry.kind === 'recipe' ? entry.recipe.id : entry.food.id;
    const wasPinned = pinnedIdSet.has(`${entry.kind}:${refId}`);
    if (wasPinned && entry.kind === 'food') {
      const aliasPinIds = pinnedFoods
        .filter((p) => p.kind === 'food' && (p.refId === refId || legacyAliasMap.get(p.refId) === refId))
        .map((p) => p.id);
      if (aliasPinIds.length > 0) await db.pinnedFoods.bulkDelete(aliasPinIds);
      else await togglePinEntry(entry.kind, refId);
    } else {
      await togglePinEntry(entry.kind, refId);
    }
    triggerHaptic(6);
    setPinnedFoods(await db.pinnedFoods.toArray());
  };

  const handleSelectPreset = useCallback((nextAmount: string, nextUnit: string) => {
    setAmount(nextAmount);
    setUnit(nextUnit);
  }, []);

  const handleSwitchTab = (tab: LogSheetType) => {
    triggerHaptic(6);
    openSheet(tab, selectedMealSlot);
  };

  const basketCalories = Math.round(sumCalories(foodBasket));
  const loggedCalories = Math.round(sumCalories(dayLogs));
  const targetCalories = userGoals ? Math.round(resolveGoalsForDate(userGoals, logDate).dailyCalories) : null;
  const isToday = logDate === getTodayIsoDate();
  const visibleTabs = LOGGER_TABS.filter((tab) => tab.id !== 'ai-scan' || !isLocalOnly);
  const selectedEntry: SearchableEntry | null = selectedRecipe
    ? { kind: 'recipe', recipe: selectedRecipe }
    : selectedFood
      ? { kind: 'food', food: selectedFood }
      : null;
  const isSelectedPinned = selectedEntry ? pinnedIdSet.has(entryKey(selectedEntry)) : false;

  const effectiveHighlightedIndex =
    displayedEntries.length === 0
      ? -1
      : highlightedIndex >= displayedEntries.length
        ? displayedEntries.length - 1
        : highlightedIndex;

  useEffect(() => {
    if (effectiveHighlightedIndex < 0 || !resultsContainerRef.current) return;
    resultsContainerRef.current.querySelector<HTMLElement>('[data-highlighted="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [effectiveHighlightedIndex]);

  const keydownStateRef = useRef({
    selectedFood, displayedEntries, highlightedIndex: effectiveHighlightedIndex, parsedAmount, isLogging,
    handleBackToResults, onClose, handleSelectEntry, handleLogFood,
  });
  useLayoutEffect(() => {
    keydownStateRef.current = {
      selectedFood, displayedEntries, highlightedIndex: effectiveHighlightedIndex, parsedAmount, isLogging,
      handleBackToResults, onClose, handleSelectEntry, handleLogFood,
    };
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const st = keydownStateRef.current;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (st.selectedFood) st.handleBackToResults();
        else st.onClose();
        return;
      }
      if (!st.selectedFood && st.displayedEntries.length > 0) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const len = st.displayedEntries.length;
          setHighlightedIndex((prev) => {
            const cur = prev >= len ? len - 1 : prev;
            return e.key === 'ArrowDown' ? (cur < len - 1 ? cur + 1 : 0) : (cur > 0 ? cur - 1 : len - 1);
          });
          return;
        }
        const isOnButton = (e.target as HTMLElement | null)?.tagName === 'BUTTON';
        if (e.key === 'Enter' && !isOnButton && st.highlightedIndex >= 0 && st.displayedEntries[st.highlightedIndex]) {
          e.preventDefault();
          st.handleSelectEntry(st.displayedEntries[st.highlightedIndex]);
          return;
        }
      }
      if (
        st.selectedFood &&
        e.key === 'Enter' &&
        (e.target as HTMLElement | null)?.tagName !== 'BUTTON' &&
        st.parsedAmount > 0 &&
        !st.isLogging
      ) {
        e.preventDefault();
        void st.handleLogFood();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const trimmedQuery = query.trim();
  const normalizedQuery = trimmedQuery.toLowerCase();
  const isCatalogPending = Boolean(trimmedQuery) && catalogSettledQuery !== normalizedQuery;
  const pickCount = trimmedQuery ? 0 : pickEntries.length;
  const hasRecentSection = !trimmedQuery && recentEntries.length > 0 && displayedEntries.length > pickCount;

  const sectionTitleAt = (idx: number): string | null => {
    if (trimmedQuery) return null;
    if (idx === 0 && pickCount > 0) return `${formatHourLabel(nowHour)} Picks`;
    if (idx === pickCount && hasRecentSection) return 'Recent';
    return null;
  };

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="Food Search"
      data-testid="food-search-drawer"
      initial={isTestEnvironment() ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={isTestEnvironment() ? undefined : { opacity: 0 }}
      transition={{ duration: 0.14, ease: 'easeOut' }}
      className="modal-viewport-overlay z-50 flex flex-col justify-end sm:items-center sm:justify-center sm:p-6 bg-black/80"
      onClick={onClose}
    >
      <motion.div
        ref={sheetRef}
        initial={isTestEnvironment() ? false : { y: 32, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={isTestEnvironment() ? undefined : { y: 24, opacity: 0 }}
        transition={{ duration: 0.2, ease: EASE_EXPRESSIVE }}
        className="modal-viewport-sheet w-full max-w-lg lg:max-w-2xl mx-auto h-[92dvh] sm:h-[80dvh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header: close, date, day total, basket */}
        <div className="shrink-0 flex items-center gap-2 px-3 sm:px-0 pb-2.5">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close food search"
            className="touch-target tactile-press w-12 h-12 shrink-0 rounded-full bg-surface-sub text-foreground flex items-center justify-center"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setIsWhenOpen((v) => !v)}
            aria-label="Change log date and meal"
            aria-expanded={isWhenOpen}
            className="touch-target tactile-press h-12 min-w-12 px-3.5 shrink-0 rounded-full bg-surface-sub text-foreground flex items-center justify-center gap-1.5"
          >
            <CalendarDays className="w-5 h-5" aria-hidden="true" />
            {!isToday && <span className="text-sm font-medium tabular-nums">{formatShortDate(logDate)}</span>}
          </button>

          <div
            data-testid="food-search-day-total"
            className="h-12 px-4 shrink-0 rounded-full border-2 border-border-focus text-foreground text-[15px] font-medium tabular-nums flex items-center"
          >
            {loggedCalories + basketCalories} / {targetCalories ?? '—'}
          </div>

          {foodBasket.length > 0 && (
            <div className="ml-auto h-12 min-w-0 rounded-full bg-surface-sub flex items-center gap-1 pl-3 pr-1">
              <button
                type="button"
                onClick={() => setIsBasketOpen((v) => !v)}
                aria-label={`Review basket, ${foodBasket.length} ${foodBasket.length === 1 ? 'food' : 'foods'}`}
                aria-expanded={isBasketOpen}
                className="tactile-press min-w-0 flex items-center gap-1"
              >
                {foodBasket.slice(-BASKET_PREVIEW_COUNT).map((item) => (
                  <span key={item.id} aria-hidden="true" className="text-2xl leading-none">
                    {foodEmoji(item.name)}
                  </span>
                ))}
                {foodBasket.length > BASKET_PREVIEW_COUNT && (
                  <span className="text-sm font-semibold text-foreground tabular-nums">
                    +{foodBasket.length - BASKET_PREVIEW_COUNT}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => void commitEntries(foodBasket)}
                disabled={isLogging}
                aria-label="Log basket"
                className="touch-target tactile-press w-10 h-10 shrink-0 rounded-full bg-foreground text-background flex items-center justify-center disabled:opacity-50"
              >
                <ArrowDown className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        <div className="flex-1 min-h-0 surface-elevated-sheet rounded-t-3xl sm:rounded-3xl px-4 sm:px-5 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-4 flex flex-col">
          <div className="w-10 h-1 rounded-full bg-border-focus mx-auto mb-1 shrink-0" aria-hidden="true" />

          {selectedFood ? (
            <div className="shrink-0 flex items-center gap-2 py-2 border-b border-border">
              <button
                type="button"
                onClick={handleBackToResults}
                aria-label="Back to search results"
                className="touch-target tactile-press w-9 h-9 rounded-full flex items-center justify-center text-foreground hover:bg-surface-sub"
              >
                <ArrowLeft className="w-5 h-5" aria-hidden="true" />
              </button>
              <h2 className="flex-1 min-w-0 text-base font-semibold text-foreground truncate">{selectedFood.name}</h2>
              {selectedEntry && (
                <button
                  type="button"
                  onClick={() => void handleTogglePin(selectedEntry)}
                  aria-label={isSelectedPinned ? `Unpin ${selectedFood.name}` : `Pin ${selectedFood.name}`}
                  aria-pressed={isSelectedPinned}
                  className={`touch-target tactile-press w-9 h-9 rounded-full flex items-center justify-center ${
                    isSelectedPinned ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground hover:bg-surface-sub'
                  }`}
                >
                  <Pin className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>
          ) : (
            <div role="tablist" aria-label="Logging methods" className="shrink-0 -mx-4 sm:-mx-5 px-2 flex border-b border-border">
              {visibleTabs.map((tab) => {
                const Icon = tab.icon;
                const active = tab.id === 'search';
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      if (!active) handleSwitchTab(tab.id);
                    }}
                    className={`relative flex-1 flex items-center justify-center gap-1.5 py-3 text-sm font-medium whitespace-nowrap transition-colors ${
                      active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Icon className="w-[18px] h-[18px]" aria-hidden="true" />
                    <span>{tab.label}</span>
                    {active && <span aria-hidden="true" className="absolute -bottom-px left-2 right-2 h-[3px] rounded-full bg-foreground" />}
                  </button>
                );
              })}
            </div>
          )}

          {isWhenOpen && (
            <div data-testid="log-when-panel" className="shrink-0 py-3 border-b border-border flex items-center gap-2">
              <input
                type="date"
                aria-label="Log date"
                value={logDate}
                onChange={(e) => {
                  if (e.target.value) setLogDate(e.target.value);
                }}
                className="h-10 px-4 rounded-full bg-surface-sub border-0 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-border-focus"
              />
              <MealCategorySelect value={selectedMealSlot} onChange={setSelectedMealSlot} auto compact />
            </div>
          )}

          {isBasketOpen && (
            <FoodStagedTray
              stagedEntries={foodBasket}
              totalStagedCalories={basketCalories}
              isLogging={isLogging}
              onRemoveItem={removeFromBasket}
              onClearAll={() => {
                clearBasket();
                setIsBasketOpen(false);
              }}
              onLogAll={() => void commitEntries(foodBasket)}
            />
          )}

          {selectedFood ? (
            <FoodPortionPanel
              selectedFood={selectedFood}
              servingOptions={servingOptions}
              activeServingOption={activeServingOption}
              amount={amount}
              unit={unit}
              parsedAmount={parsedAmount}
              scaledNutrition={scaledNutrition}
              isLogging={isLogging}
              onSelectServingOption={handleSelectServingOption}
              onAmountChange={handleAmountChange}
              onSelectPreset={handleSelectPreset}
              onStageAndAddAnother={handleStageAndAddAnother}
              onLogFood={handleLogFood}
            />
          ) : (
            <div className="flex-1 min-h-0 flex flex-col">
              <div
                ref={resultsContainerRef}
                data-testid="food-search-results"
                className="flex-1 overflow-y-auto overscroll-contain min-h-0"
              >
                {!trimmedQuery && (
                  <FoodFavoritesStrip entries={favoriteEntries} onSelect={handleSelectEntry} onAdd={handleAddToBasket} />
                )}

                {onlineSearchEnabled && trimmedQuery && (isOnlineLoading || onlineError) && (
                  <div className="flex items-center gap-1.5 px-1 pt-3 text-xs">
                    {isOnlineLoading ? (
                      <>
                        <Loader2 className="w-3 h-3 animate-spin text-muted-foreground shrink-0" aria-hidden="true" />
                        <span className="text-muted-foreground">Searching online food databases...</span>
                      </>
                    ) : (
                      <div className="flex items-center justify-between gap-2 w-full">
                        <span className="text-[var(--neutral-over)]">{onlineError}</span>
                        <button
                          type="button"
                          onClick={() => {
                            if (normalizedQuery) onlineQueryCache.delete(normalizedQuery);
                            void runOnlineSearch(trimmedQuery, normalizedQuery);
                          }}
                          className="tactile-press shrink-0 px-2.5 py-1 rounded-full bg-surface-sub text-xs font-semibold text-foreground"
                        >
                          Retry
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {displayedEntries.length > 0 ? (
                  <>
                    {displayedEntries.map((entry, idx) => {
                      const title = sectionTitleAt(idx);
                      return (
                        <React.Fragment key={entryKey(entry)}>
                          {title && <h3 className="px-1 pt-4 pb-1 text-lg font-semibold text-foreground">{title}</h3>}
                          <FoodSearchRow
                            entry={entry}
                            isHighlighted={effectiveHighlightedIndex === idx}
                            onSelect={handleSelectEntry}
                            onAdd={handleAddToBasket}
                          />
                        </React.Fragment>
                      );
                    })}
                    {onlineSearchEnabled && trimmedQuery && !isOnlineLoading && !onlineQueryCache.has(normalizedQuery) && (
                      <div className="pt-3 pb-1">
                        <button
                          type="button"
                          onClick={() => void runOnlineSearch(trimmedQuery, normalizedQuery)}
                          className="tactile-press w-full py-2.5 px-3 rounded-full bg-surface-sub hover:bg-accent text-sm font-medium text-foreground flex items-center justify-center gap-1.5"
                        >
                          <Globe className="w-4 h-4" aria-hidden="true" />
                          <span>Search online</span>
                        </button>
                      </div>
                    )}
                  </>
                ) : isOnlineLoading || isCatalogPending ? (
                  <FoodRowSkeleton count={4} />
                ) : (
                  <div className="py-12 text-center text-muted-foreground text-sm flex flex-col items-center gap-3">
                    <p>
                      {trimmedQuery
                        ? onlineSearchEnabled
                          ? 'No matching foods found.'
                          : 'No matching offline foods found. Online food search is paused in Local-Only Mode (you can enable it anytime in Settings).'
                        : 'Search for a food below to get started.'}
                    </p>
                    {onlineSearchEnabled && trimmedQuery && !onlineQueryCache.has(normalizedQuery) && (
                      <button
                        type="button"
                        onClick={() => void runOnlineSearch(trimmedQuery, normalizedQuery)}
                        className="tactile-press py-2 px-4 rounded-full bg-surface-sub hover:bg-accent text-sm font-medium text-foreground inline-flex items-center gap-1.5"
                      >
                        <Globe className="w-4 h-4" aria-hidden="true" />
                        <span>Search online</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="shrink-0 pt-2.5">
                <div className="relative">
                  <Search className="w-5 h-5 absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <input
                    type="text"
                    aria-label="Search foods"
                    placeholder="Search for a food"
                    value={query}
                    onChange={(e) => handleQueryChange(e.target.value)}
                    autoFocus={prefersFinePointer}
                    enterKeyHint="search"
                    className="w-full h-12 pl-12 pr-10 text-base rounded-full bg-surface-sub border-0 focus:outline-none focus:ring-1 focus:ring-border-focus text-foreground placeholder:text-muted-foreground"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => handleQueryChange('')}
                      aria-label="Clear search query"
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground after:absolute after:-inset-2.5 after:content-['']"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}

export function FoodSearchDrawer({ open, date, mealSlot, onClose, searchDebounceMs }: FoodSearchDrawerProps) {
  return (
    <AnimatePresence>
      {open && (
        <FoodSearchContent
          key={`${date}-${mealSlot}`}
          date={date}
          mealSlot={mealSlot}
          onClose={onClose}
          searchDebounceMs={searchDebounceMs}
        />
      )}
    </AnimatePresence>
  );
}
