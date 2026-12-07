export function readCollectionPagination(query: Record<string, unknown>) {
  const positiveInteger = (value: unknown, fallback: number) => {
    if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) return fallback;
    const number = Number(value);
    return Number.isSafeInteger(number) ? number : fallback;
  };

  return {
    requested: ['page', 'pageSize', 'q', 'status'].some((key) => query[key] !== undefined),
    page: positiveInteger(query.page, 1),
    pageSize: Math.min(positiveInteger(query.pageSize, 20), 100),
    search: typeof query.q === 'string' ? query.q.trim().slice(0, 200) : '',
    status: typeof query.status === 'string' ? query.status : 'all',
  };
}

export function collectionPage(page: number, pageSize: number, total: number) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return { page: Math.min(page, totalPages), pageSize, total, totalPages };
}

export function collectionStatusCounts(rows: Array<{ status: string; count: number | string }>): Record<string, number> {
  const counts = Object.fromEntries(rows.map(({ status, count }) => [status, Number(count)]));
  return { ...counts, all: rows.reduce((total, { count }) => total + Number(count), 0) };
}
