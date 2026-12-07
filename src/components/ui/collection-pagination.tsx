"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import ProjectButton from "@/components/ui/project-button";
import type { CollectionPageInfo } from "@/components/ui/use-paginated-collection";

const number = new Intl.NumberFormat("ar");

export default function CollectionPagination({ pagination, onPageChange, loading }: {
  pagination: CollectionPageInfo;
  onPageChange: (page: number) => void;
  loading: boolean;
}) {
  const { page, pageSize, total, totalPages } = pagination;
  if (total === 0) return null;

  const first = number.format((page - 1) * pageSize + 1);
  const last = number.format(Math.min(page * pageSize, total));
  return (
    <nav aria-label="صفحات النتائج" className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-[18px] border border-slate-200 bg-white px-3 py-2.5 dark:border-white/10 dark:bg-[#0d243b]" dir="rtl">
      <div className="min-w-0 text-xs text-slate-600 dark:text-slate-300" aria-live="polite">
        <bdi>{first}–{last}</bdi> من {number.format(total)} نتيجة
      </div>
      {totalPages > 1 && (
        <div className="flex max-w-full flex-wrap items-center justify-between gap-2 max-sm:w-full">
          <ProjectButton variant="secondary" className="min-h-11 px-2.5" disabled={loading || page <= 1} onClick={() => onPageChange(page - 1)}>
            <ChevronRight aria-hidden="true" /> السابق
          </ProjectButton>
          <span className="text-xs font-medium tabular-nums text-slate-600 dark:text-slate-300" aria-live="polite">
            صفحة {number.format(page)} من {number.format(totalPages)}
          </span>
          <ProjectButton variant="secondary" className="min-h-11 px-2.5" disabled={loading || page >= totalPages} onClick={() => onPageChange(page + 1)}>
            التالي <ChevronLeft aria-hidden="true" />
          </ProjectButton>
        </div>
      )}
    </nav>
  );
}
