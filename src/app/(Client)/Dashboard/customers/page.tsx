"use client";

import Link from "next/link";
import { useRef } from "react";
import { useRouter } from "next/navigation";
import { Mail, Phone, UserRound, Users } from "lucide-react";
import { CollectionCard, CollectionGrid, CollectionMobileCard, CollectionMobileList, CollectionState, CollectionTable, CollectionTableBody, CollectionTableHead, CollectionToolbar, CollectionStatusFilters, CollectionSelectionBox, collectionRowClass, useCollectionDisplay } from "@/components/ui/collection-display";
import BulkSelectionBar from "@/components/ui/bulk-selection-bar";
import CollectionPagination from "@/components/ui/collection-pagination";
import FloatingNotice from "@/components/ui/floating-notice";
import ItemActionsDropdown from "@/components/ui/item-actions-dropdown";
import ProjectButton from "@/components/ui/project-button";
import ProjectLoading from "@/components/ui/project-loading";
import { usePaginatedCollection, type CollectionPageInfo } from "@/components/ui/use-paginated-collection";

type Customer = {
  id: number;
  fullName: string;
  username: string | null;
  email: string;
  phone: string;
  country: string;
  status: "active" | "suspended" | "disabled";
  lastLoginAt: string | null;
  createdAt: string;
};

const statusLabel: Record<Customer["status"], string> = {
  active: "نشط",
  suspended: "معلّق",
  disabled: "معطّل",
};

type CustomerFilter = "all" | Customer["status"];
type CustomerPage = { customers: Customer[]; pagination: CollectionPageInfo; counts: Record<string, number> };

const filters: Array<{ value: CustomerFilter; label: string; dot: string }> = [
  { value: "all", label: "الكل", dot: "bg-[#0758e9]" },
  { value: "active", label: statusLabel.active, dot: "bg-emerald-500" },
  { value: "suspended", label: statusLabel.suspended, dot: "bg-amber-500" },
  { value: "disabled", label: statusLabel.disabled, dot: "bg-red-500" },
];

const loadError = "تعذر تحميل العملاء حاليًا.";

export default function CustomersPage() {
  const router = useRouter();
  const resultsStart = useRef<HTMLDivElement>(null);
  const collection = usePaginatedCollection<CustomerPage, CustomerFilter>({ endpoint: "/api/admin/customers", initialStatus: "all" });
  const { view, setView, selected, setSelected, selectionMode: gridSelectionMode, setSelectionMode: setGridSelectionMode, toggle: toggleCustomer, setAll: setAllCustomers } = useCollectionDisplay<number>("customers", "row");
  const customers = collection.data?.customers ?? [];

  const allVisibleSelected = customers.length > 0 && customers.every((customer) => selected.has(customer.id));
  const toggleAllVisible = () => setAllCustomers(customers.map((customer) => customer.id), !allVisibleSelected);
  const changePage = (page: number) => {
    collection.setPage(page);
    resultsStart.current?.scrollIntoView({ block: "start" });
  };
  const customerProps = (customer: Customer): CustomerItemProps => ({
    customer,
    selected: selected.has(customer.id),
    onToggle: () => toggleCustomer(customer.id),
    onOpen: () => router.push(`/Dashboard/customers/${customer.id}`),
    onEdit: () => router.push(`/Dashboard/customers/${customer.id}?edit=1`),
  });

  return (
    <div className="min-w-0 space-y-4">
      <CollectionToolbar
        icon={Users} title="العملاء" description="عرض وإدارة حسابات عملاء Radius Lord"
        view={view} onViewChange={setView} selectionMode={gridSelectionMode}
        onSelectionModeChange={(enabled) => { setGridSelectionMode(enabled); if (!enabled) setSelected(new Set()); }}
        allSelected={allVisibleSelected} onToggleAll={toggleAllVisible}
        searchRow query={collection.query} onQueryChange={collection.setQuery} searchPlaceholder="بحث بالاسم، المستخدم، الهاتف..."
        filters={<CollectionStatusFilters wrap value={collection.status} onChange={collection.setStatus} items={filters.map((filter) => ({ ...filter, count: collection.counts?.[filter.value] ?? 0 }))} />}
      />

      <BulkSelectionBar count={selected.size} noun="العملاء" selectionScope="تحديد الكل يخص الصفحة الحالية"
        allSelected={allVisibleSelected} onToggleAll={toggleAllVisible} onClearSelection={() => setSelected(new Set())}
        show={{ activate: true, suspend: true, disable: true }} handlers={{ activate: () => {}, suspend: () => {}, disable: () => {} }} />

      <div ref={resultsStart} aria-busy={collection.loading} className="min-w-0 scroll-mt-4 space-y-4">
        {collection.failed && <CollectionState><span>{loadError}</span><ProjectButton variant="secondary" className="ms-3" onClick={collection.retry}>إعادة المحاولة</ProjectButton></CollectionState>}
        {collection.loading && (customers.length ? <ProjectLoading compact>جارٍ تحديث العملاء...</ProjectLoading> : <CollectionState loading>جارٍ تحميل العملاء...</CollectionState>)}
        {!collection.loading && !collection.failed && customers.length === 0 && <CollectionState>لا يوجد عملاء مطابقون.</CollectionState>}
        {customers.length > 0 && (view === "grid" ? (
          <CollectionGrid className="!items-start">
            {customers.map((customer) => <CustomerCard key={customer.id} {...customerProps(customer)} selectionMode={gridSelectionMode} />)}
          </CollectionGrid>
        ) : (
          <>
            <CollectionTable minWidth="690px" rowCards fixedLayout>
              <CollectionTableHead rowCards><tr>
                <th className="w-12 p-3 text-center"><CollectionSelectionBox checked={allVisibleSelected} onChange={toggleAllVisible} label="تحديد كل العملاء في الصفحة" /></th>
                <th className="w-1/4 px-2">العميل</th><th className="px-2">اسم المستخدم</th><th className="px-2">الهاتف</th><th className="px-2">الدولة</th><th className="px-2">الحالة</th><th className="px-2">تاريخ الإنشاء</th><th className="w-14 text-center">إجراء</th>
              </tr></CollectionTableHead>
              <CollectionTableBody rowCards>{customers.map((customer) => <CustomerRow key={customer.id} {...customerProps(customer)} />)}</CollectionTableBody>
            </CollectionTable>
            <CollectionMobileList className="space-y-4">
              {customers.map((customer) => <CustomerMobileRow key={customer.id} {...customerProps(customer)} />)}
            </CollectionMobileList>
          </>
        ))}
        {collection.data?.pagination && <CollectionPagination pagination={collection.data.pagination} loading={collection.loading} onPageChange={changePage} />}
      </div>
      <FloatingNotice error={collection.showError ? loadError : undefined} onDismiss={collection.dismissError} />
    </div>
  );
}

function Status({ status }: { status: Customer["status"] }) {
  const tone = status === "active" ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400" : status === "suspended" ? "bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400" : "bg-red-50 text-red-500 dark:bg-red-500/10 dark:text-red-400";
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold ${tone}`}><i className="h-1.5 w-1.5 rounded-full bg-current" />{statusLabel[status]}</span>;
}

type CustomerItemProps = {
  customer: Customer;
  selected: boolean;
  onToggle: () => void;
  onOpen: () => void;
  onEdit: () => void;
};

function CustomerCard({ customer, selectionMode, selected, onToggle, onOpen, onEdit }: CustomerItemProps & { selectionMode: boolean }) {
  return (
    <CollectionCard selectionMode={selectionMode} selected={selected} onToggle={onToggle} onOpen={onOpen}>
      <CustomerCardHeader customer={customer}>
        {!selectionMode && <ItemActionsDropdown show={{ view: true, edit: true }} handlers={{ view: onOpen, edit: onEdit }} />}
      </CustomerCardHeader>
      <CustomerContactDetails customer={customer} />
    </CollectionCard>
  );
}

function CustomerRow({ customer, selected, onToggle, onOpen, onEdit }: CustomerItemProps) {
  return (
    <tr onClick={onOpen} className={collectionRowClass(selected) + " [overflow-wrap:anywhere] [&>td]:p-2"}>
      <td className="text-center" onClick={(event) => event.stopPropagation()}><CollectionSelectionBox checked={selected} onChange={onToggle} label={"تحديد " + customer.fullName} /></td>
      <td>
        <Link href={"/Dashboard/customers/" + customer.id} prefetch={false} onClick={(event) => event.stopPropagation()} className="font-semibold text-[#17386d] hover:underline dark:text-[#d8d2dc]">{customer.fullName}</Link>
        <div className="mt-1 text-[10px] text-slate-500 dark:text-slate-400"><bdi>{customer.email}</bdi></div>
      </td>
      <td><bdi>{customer.username ? "@" + customer.username : "—"}</bdi></td>
      <td><bdi dir="ltr">{customer.phone}</bdi></td>
      <td>{customer.country}</td>
      <td><Status status={customer.status} /></td>
      <td>{formatDate(customer.createdAt)}</td>
      <td className="text-center"><ItemActionsDropdown show={{ view: true, edit: true }} handlers={{ view: onOpen, edit: onEdit }} /></td>
    </tr>
  );
}

function CustomerMobileRow({ customer, selected, onToggle, onOpen, onEdit }: CustomerItemProps) {
  return (
    <CollectionMobileCard onOpen={onOpen}>
      <CustomerCardHeader customer={customer}>
        <div className="flex shrink-0 items-center gap-1 [&_button]:min-h-11 [&_button]:min-w-11 [&_label]:min-h-11 [&_label]:min-w-11">
          <CollectionSelectionBox checked={selected} onChange={onToggle} label={"تحديد " + customer.fullName} />
          <ItemActionsDropdown show={{ view: true, edit: true }} handlers={{ view: onOpen, edit: onEdit }} />
        </div>
      </CustomerCardHeader>
      <CustomerContactDetails customer={customer} />
    </CollectionMobileCard>
  );
}

function CustomerCardHeader({ customer, children }: { customer: Customer; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-wrap items-start gap-3 [overflow-wrap:anywhere]">
      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#e9f2ff] text-[#0758e9] dark:bg-white/[.06] dark:text-[#8ab5ff]">
        <UserRound className="h-5 w-5" aria-hidden="true" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold">{customer.fullName}</div>
        {customer.username && <div className="mt-1 text-xs text-slate-500 dark:text-slate-400"><bdi>@{customer.username}</bdi></div>}
        <div className="mt-1.5"><Status status={customer.status} /></div>
      </div>
      {children}
    </div>
  );
}

function CustomerContactDetails({ customer }: { customer: Customer }) {
  return (
    <div className="mt-3 space-y-2 border-t border-slate-100 pt-3 text-xs text-slate-500 [overflow-wrap:anywhere] dark:border-white/[.07] dark:text-slate-400">
      <div className="flex items-start gap-2"><Mail aria-label="البريد الإلكتروني" className="h-4 w-4 shrink-0" /><bdi>{customer.email}</bdi></div>
      <div className="flex items-start gap-2"><Phone aria-label="الهاتف" className="h-4 w-4 shrink-0" /><bdi dir="ltr">{customer.phone}</bdi></div>
      <div className="flex flex-wrap items-center justify-between gap-2"><span>{customer.country}</span><span>{formatDate(customer.createdAt)}</span></div>
    </div>
  );
}

function formatDate(value: string) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("ar", { year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));
}
