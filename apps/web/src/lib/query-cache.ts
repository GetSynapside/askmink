import { useCallback, useEffect, useRef, useState } from 'react';
import { getActiveWorkspaceId } from '@/lib/api';

type CacheEntry<T = any> = {
  data: T;
  updatedAt: number;
};

const DEFAULT_STALE_TIME_MS = 15_000;

const cacheStore = new Map<string, CacheEntry>();
const listeners = new Map<string, Set<() => void>>();
const inFlightRequests = new Map<string, Promise<any>>();

function scopedKey(key: string): string {
  const ws = getActiveWorkspaceId() || 'default';
  return `${ws}::${key}`;
}

function notifyKey(fullKey: string) {
  const subs = listeners.get(fullKey);
  if (!subs) return;
  for (const fn of subs) {
    fn();
  }
}

export function getCachedData<T>(key: string): T | undefined {
  return cacheStore.get(scopedKey(key))?.data as T | undefined;
}

export function setCachedData<T>(key: string, data: T): void {
  const fullKey = scopedKey(key);
  cacheStore.set(fullKey, { data, updatedAt: Date.now() });
  notifyKey(fullKey);
}

export function mutateCachedData<T>(
  key: string,
  updater: (prev: T | undefined) => T
): T {
  const fullKey = scopedKey(key);
  const prev = cacheStore.get(fullKey)?.data as T | undefined;
  const next = updater(prev);
  cacheStore.set(fullKey, { data: next, updatedAt: Date.now() });
  notifyKey(fullKey);
  return next;
}

export function invalidateQueryCache(prefix?: string): void {
  if (!prefix) {
    clearQueryCache();
    return;
  }
  const wsPrefix = `${getActiveWorkspaceId() || 'default'}::${prefix}`;
  for (const key of cacheStore.keys()) {
    if (key.startsWith(wsPrefix)) {
      cacheStore.delete(key);
    }
  }
}

export function clearQueryCache(): void {
  cacheStore.clear();
  inFlightRequests.clear();
  for (const subs of listeners.values()) {
    for (const fn of subs) {
      fn();
    }
  }
}

export function useCachedQuery<T>(
  key: string | null,
  fetcher: () => Promise<T>,
  options?: {
    enabled?: boolean;
    staleTime?: number;
  }
) {
  const enabled = options?.enabled ?? true;
  const staleTime = options?.staleTime ?? DEFAULT_STALE_TIME_MS;
  const fullKey = key && enabled ? scopedKey(key) : null;

  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const requestSeqRef = useRef(0);
  const fullKeyRef = useRef(fullKey);
  fullKeyRef.current = fullKey;

  const [, setVersion] = useState(0);
  const [validatingKey, setValidatingKey] = useState<string | null>(fullKey);
  const [errorState, setErrorState] = useState<{ key: string | null; error: Error | null }>({
    key: null,
    error: null,
  });

  useEffect(() => {
    if (!fullKey) return;
    const bump = () => setVersion((v) => v + 1);
    let setForKey = listeners.get(fullKey);
    if (!setForKey) {
      setForKey = new Set();
      listeners.set(fullKey, setForKey);
    }
    setForKey.add(bump);
    return () => {
      setForKey?.delete(bump);
      if (setForKey && setForKey.size === 0) {
        listeners.delete(fullKey);
      }
    };
  }, [fullKey]);

  const runFetch = useCallback(async () => {
    const targetFullKey = fullKeyRef.current;
    if (!targetFullKey) return undefined;

    const seq = ++requestSeqRef.current;
    setValidatingKey(targetFullKey);
    setErrorState({ key: targetFullKey, error: null });

    try {
      let pending = inFlightRequests.get(targetFullKey) as Promise<T> | undefined;
      if (!pending) {
        pending = fetcherRef.current().finally(() => {
          if (inFlightRequests.get(targetFullKey) === pending) {
            inFlightRequests.delete(targetFullKey);
          }
        });
        inFlightRequests.set(targetFullKey, pending);
      }
      const fresh = await pending;
      if (fullKeyRef.current !== targetFullKey || requestSeqRef.current !== seq) {
        return fresh;
      }
      cacheStore.set(targetFullKey, { data: fresh, updatedAt: Date.now() });
      notifyKey(targetFullKey);
      setVersion((v) => v + 1);
      return fresh;
    } catch (err) {
      if (fullKeyRef.current === targetFullKey && requestSeqRef.current === seq) {
        setErrorState({ key: targetFullKey, error: err as Error });
      }
      return undefined;
    } finally {
      if (fullKeyRef.current === targetFullKey && requestSeqRef.current === seq) {
        setValidatingKey(null);
      }
    }
  }, []);

  useEffect(() => {
    if (!fullKey) {
      setValidatingKey(null);
      return;
    }
    const existing = cacheStore.get(fullKey);
    if (existing && staleTime > 0 && Date.now() - existing.updatedAt < staleTime) {
      setValidatingKey(null);
      return;
    }
    void runFetch();
  }, [fullKey, staleTime, runFetch]);

  const setData = useCallback(
    (next: T | ((prev: T | undefined) => T)) => {
      const targetFullKey = fullKeyRef.current;
      if (!targetFullKey) return;
      const prev = cacheStore.get(targetFullKey)?.data as T | undefined;
      const value = typeof next === 'function' ? (next as (p: T | undefined) => T)(prev) : next;
      cacheStore.set(targetFullKey, { data: value, updatedAt: Date.now() });
      notifyKey(targetFullKey);
      setVersion((v) => v + 1);
    },
    []
  );

  const entry = fullKey ? (cacheStore.get(fullKey) as CacheEntry<T> | undefined) : undefined;
  const hasData = entry !== undefined;
  const data = entry?.data;
  const isValidating = Boolean(fullKey) && validatingKey === fullKey;
  const error = errorState.key === fullKey ? errorState.error : null;
  const isLoading = Boolean(fullKey) && !hasData && !error;

  return {
    data,
    hasData,
    isLoading,
    isValidating,
    error,
    refresh: runFetch,
    setData,
  };
}
