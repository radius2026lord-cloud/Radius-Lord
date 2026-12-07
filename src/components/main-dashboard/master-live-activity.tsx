"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Activity, CreditCard, UserRound } from "lucide-react";
import { CollectionMobileCard, CollectionMobileList, CollectionState, CollectionStatusFilters, CollectionTable, CollectionTableBody, CollectionTableHead, CollectionToolbar, collectionRowClass } from "@/components/ui/collection-display";
import CollectionPagination from "@/components/ui/collection-pagination";
import FloatingNotice from "@/components/ui/floating-notice";
import ProjectButton from "@/components/ui/project-button";
import { useClock24h } from "@/components/ui/project-clock-provider";
import { ProjectCardIcon, ProjectInfoCard, type InfoCardTone } from "@/components/ui/project-info-card";
import ProjectLoading from "@/components/ui/project-loading";
import { usePaginatedCollection, type CollectionPageInfo } from "@/components/ui/use-paginated-collection";

type MasterActivity = {
  id: string;
  customerId: number;
  type: string;
  customerName: string;
  username: string | null;
  title: string;
  description: string;
  paymentCode?: string | null;
  totalAmount?: number;
  currency?: string | null;
  status?: string | null;
  createdAt: string;
};

type Summary = { newAccountsToday: number; paymentOrdersToday: number; awaitingConfirmation: number; paidToday: number };
type ActivityPage = { activity: MasterActivity[]; summary: Summary; pagination: CollectionPageInfo; counts: Record<string, number> };
type ActivityFilter = "all" | "account" | "pending" | "awaiting_confirmation" | "paid";

const filters: Array<{ value: ActivityFilter; label: string; dot: string }> = [
  { value: "all", label: "الكل", dot: "bg-[#0758e9]" },
  { value: "account", label: "حساب جديد", dot: "bg-violet-500" },
  { value: "pending", label: "جديد", dot: "bg-blue-500" },
  { value: "awaiting_confirmation", label: "بانتظار التأكيد", dot: "bg-amber-500" },
  { value: "paid", label: "مدفوع", dot: "bg-emerald-500" },
];

const summaryCards = [
  { key: "newAccountsToday", label: "حسابات جديدة اليوم", icon: UserRound, tone: "info" },
  { key: "paymentOrdersToday", label: "طلبات دفع اليوم", icon: CreditCard, tone: "info" },
  { key: "awaitingConfirmation", label: "بانتظار التأكيد", icon: Activity, tone: "pending" },
  { key: "paidToday", label: "مدفوع اليوم", icon: CreditCard, tone: "success" },
] satisfies Array<{ key: keyof Summary; label: string; icon: typeof Activity; tone: InfoCardTone }>;

const statusStyles: Record<string, [string, string]> = {
  account: ["حساب جديد", "bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-300"],
  pending: ["جديد", "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300"],
  awaiting_confirmation: ["بانتظار التأكيد", "bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300"],
  paid: ["مدفوع", "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"],
};

const loadError = "تعذر تحميل النشاط المباشر حاليًا.";

function ActivityStatus({ item }: { item: MasterActivity }) {
  const status = item.type === "account_created" ? "account" : item.status || "pending";
  const [label, style] = statusStyles[status] ?? [status, "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300"];
  return <span className={"inline-flex max-w-full rounded-full px-2.5 py-1 text-xs font-medium " + style}>{label}</span>;
}

function activityAmount(item: MasterActivity) {
  if (typeof item.totalAmount !== "number") return "—";
  return [item.totalAmount, item.currency].join(" ").trim();
}

function activityHref(item: MasterActivity) {
  return item.paymentCode ? "/Dashboard/payments?code=" + encodeURIComponent(item.paymentCode)
    : "/Dashboard/customers/" + item.customerId;
}

export default function MasterLiveActivity() {
  const router = useRouter();
  const clock24h = useClock24h();
  const formatter = useMemo(() => new Intl.DateTimeFormat("ar", {
    dateStyle: "short", timeStyle: "short", hour12: !clock24h,
  }), [clock24h]);
  const resultsStart = useRef<HTMLDivElement>(null);
  const [homepage, setHomepage] = useState({ showOverview: true, showActivity: true });
  const collection = usePaginatedCollection<ActivityPage, ActivityFilter>({
    endpoint: "/api/billing/admin/activity", initialStatus: "all", refreshInterval: 15_000,
  });
  const rows = collection.data?.activity ?? [];
  const summary = collection.latestData?.summary;

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/admin/platform-settings/ui-preferences", {
      credentials: "include", cache: "no-store", signal: controller.signal,
    }).then((response) => response.ok ? response.json() : null).then((data) => {
      const preferences = data?.preferences?.homepage;
      if (preferences && !controller.signal.aborted) {
        setHomepage({ showOverview: preferences.showOverview ?? true, showActivity: preferences.showActivity ?? true });
      }
    }).catch(() => {});
    return () => controller.abort();
  }, []);

  const changePage = (page: number) => {
    collection.setPage(page);
    resultsStart.current?.scrollIntoView({ block: "start" });
  };

  return (
    <div className="min-w-0 space-y-4" dir="rtl">
      {homepage.showOverview && (
        <div className="grid min-w-0 grid-cols-1 items-start gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {summaryCards.map(({ key, label, icon, tone }) => (
            <ProjectInfoCard key={key} tone={tone} className="flex items-start justify-between gap-2">
              <div className="min-w-0 break-words">
                <p className="text-xs text-slate-600 dark:text-slate-300">{label}</p>
                <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">{summary?.[key] ?? "—"}</p>
              </div>
              <ProjectCardIcon icon={icon} tone={tone} />
            </ProjectInfoCard>
          ))}
        </div>
      )}
      {homepage.showActivity && (
        <>
          <CollectionToolbar
            icon={Activity} title="النشاط المباشر" description="متابعة إنشاء الحسابات واختيار الخطط وطلبات الدفع"
            searchRow query={collection.query} onQueryChange={collection.setQuery} searchPlaceholder="بحث بالعميل، المستخدم، كود الدفع..."
            filters={<CollectionStatusFilters wrap value={collection.status} onChange={collection.setStatus} items={filters.map((filter) => ({ ...filter, count: collection.counts?.[filter.value] ?? 0 }))} />}
          />
          <div ref={resultsStart} aria-busy={collection.loading} className="min-w-0 scroll-mt-4 space-y-4">
            {collection.failed && <CollectionState><span>{loadError}</span><ProjectButton variant="secondary" className="ms-3" onClick={collection.retry}>إعادة المحاولة</ProjectButton></CollectionState>}
            {collection.loading && (rows.length ? <ProjectLoading compact>جارٍ تحديث النشاط...</ProjectLoading> : <CollectionState loading>جارٍ تحميل النشاط...</CollectionState>)}
            {!collection.loading && !collection.failed && rows.length === 0 && <CollectionState>لا يوجد نشاط مطابق.</CollectionState>}
            {rows.length > 0 && (
              <>
                <CollectionTable minWidth="690px" rowCards fixedLayout>
                  <CollectionTableHead rowCards><tr className="[&>th]:p-2">
                    <th className="w-1/5">العميل</th><th className="w-1/4">النشاط</th><th>كود الدفع</th><th>المبلغ</th><th>الحالة</th><th>التاريخ</th>
                  </tr></CollectionTableHead>
                  <CollectionTableBody rowCards>{rows.map((item) => (
                    <tr key={item.id} onClick={() => router.push(activityHref(item))} className={collectionRowClass() + " [overflow-wrap:anywhere] [&>td]:p-2"}>
                      <td>
                        <Link href={activityHref(item)} prefetch={false} onClick={(event) => event.stopPropagation()} className="font-semibold text-[#17386d] hover:underline dark:text-white">{item.customerName || "—"}</Link>
                        {item.username && <span className="block text-xs text-slate-500 dark:text-slate-400"><bdi>@{item.username}</bdi></span>}
                      </td>
                      <td><strong className="block">{item.title}</strong><span className="text-slate-500 dark:text-slate-400">{item.description}</span></td>
                      <td><bdi className="font-mono text-[#0758e9] dark:text-blue-300">{item.paymentCode || "—"}</bdi></td>
                      <td><bdi>{activityAmount(item)}</bdi></td>
                      <td><ActivityStatus item={item} /></td>
                      <td><time dateTime={item.createdAt}>{formatter.format(new Date(item.createdAt))}</time></td>
                    </tr>
                  ))}</CollectionTableBody>
                </CollectionTable>
                <CollectionMobileList className="space-y-4">{rows.map((item) => (
                  <CollectionMobileCard key={item.id} onOpen={() => router.push(activityHref(item))}>
                    <div className="flex flex-wrap items-start justify-between gap-2 [overflow-wrap:anywhere]">
                      <div className="min-w-0 flex-1">
                        <Link href={activityHref(item)} prefetch={false} onClick={(event) => event.stopPropagation()} className="text-sm font-semibold text-[#17386d] hover:underline dark:text-white">{item.customerName || item.title}</Link>
                        {item.username && <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400"><bdi>@{item.username}</bdi></div>}
                      </div>
                      <ActivityStatus item={item} />
                    </div>
                    <div className="mt-3 space-y-1 text-xs [overflow-wrap:anywhere]">
                      <p className="font-medium">{item.title}</p>
                      <p className="text-slate-600 dark:text-slate-300">{item.description}</p>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs [overflow-wrap:anywhere] dark:border-white/10">
                      {item.paymentCode && <bdi className="font-mono text-[#0758e9] dark:text-blue-300">{item.paymentCode}</bdi>}
                      {typeof item.totalAmount === "number" && <bdi className="font-semibold">{activityAmount(item)}</bdi>}
                      <time className="text-slate-500 dark:text-slate-400" dateTime={item.createdAt}>{formatter.format(new Date(item.createdAt))}</time>
                    </div>
                  </CollectionMobileCard>
                ))}</CollectionMobileList>
              </>
            )}
            {collection.data?.pagination && <CollectionPagination pagination={collection.data.pagination} loading={collection.loading} onPageChange={changePage} />}
          </div>
        </>
      )}
      <FloatingNotice error={collection.showError ? loadError : undefined} onDismiss={collection.dismissError} />
    </div>
  );
}
