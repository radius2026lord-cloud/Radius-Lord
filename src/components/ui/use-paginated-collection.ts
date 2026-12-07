"use client";

import { useEffect, useState } from "react";

export type CollectionPageInfo = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

type PaginatedResponse = {
  pagination: CollectionPageInfo;
  counts: Record<string, number>;
};

export function usePaginatedCollection<Data extends PaginatedResponse, Status extends string>({
  endpoint, initialStatus, refreshInterval,
}: {
  endpoint: string;
  initialStatus: Status;
  refreshInterval?: number;
}) {
  const [query, setQuery] = useState("");
  const [request, setRequest] = useState({ search: "", status: initialStatus, page: 1 });
  const [retryNumber, setRetryNumber] = useState(0);
  const [result, setResult] = useState<{ requestKey: string; filterKey: string; searchKey: string; data: Data }>();
  const [failure, setFailure] = useState<{ requestKey: string; showNotice: boolean }>();
  const { search, status, page } = request;
  const nextSearch = query.trim();
  const searchKey = JSON.stringify([endpoint, search]);
  const filterKey = JSON.stringify([searchKey, status]);
  const requestKey = JSON.stringify([filterKey, page, retryNumber]);

  useEffect(() => {
    if (nextSearch === search) return;
    const timer = window.setTimeout(() => {
      setRequest((current) => ({ ...current, search: nextSearch, page: 1 }));
    }, nextSearch ? 300 : 0);
    return () => window.clearTimeout(timer);
  }, [nextSearch, search]);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ page: String(page), q: search, status });
    let timer: number | undefined;

    async function load(background = false) {
      try {
        const response = await fetch(`${endpoint}?${params}`, {
          credentials: "include", cache: "no-store", signal: controller.signal,
        });
        if (!response.ok) throw new Error(`Collection request failed (${response.status})`);
        const data: Data = await response.json();
        if (controller.signal.aborted) return;
        setResult({ requestKey, filterKey, searchKey, data });
        setFailure(undefined);
      } catch {
        if (!controller.signal.aborted && !background) setFailure({ requestKey, showNotice: true });
      } finally {
        if (!controller.signal.aborted && page === 1 && refreshInterval) {
          timer = window.setTimeout(() => void load(true), refreshInterval);
        }
      }
    }
    void load();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [endpoint, filterKey, page, refreshInterval, requestKey, search, searchKey, status]);

  const currentFailure = failure?.requestKey === requestKey ? failure : undefined;
  const retry = () => setRetryNumber((number) => number + 1);

  return {
    data: result?.filterKey === filterKey ? result.data : undefined,
    latestData: result?.data,
    counts: result?.searchKey === searchKey ? result.data.counts : undefined,
    loading: nextSearch !== search || (result?.requestKey !== requestKey && !currentFailure),
    failed: nextSearch === search && Boolean(currentFailure),
    showError: nextSearch === search && Boolean(currentFailure?.showNotice),
    dismissError: () => setFailure((current) => current && { ...current, showNotice: false }),
    retry,
    query,
    setQuery,
    status,
    setStatus: (nextStatus: Status) => setRequest((current) => (
      nextStatus === current.status && nextSearch === current.search
        ? current : { status: nextStatus, search: nextSearch, page: 1 }
    )),
    setPage: (nextPage: number) => {
      if (nextPage === page) {
        retry();
        return;
      }
      setRequest((current) => ({ ...current, page: nextPage }));
    },
  };
}
