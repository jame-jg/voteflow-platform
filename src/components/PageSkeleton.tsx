import { useLocation } from "react-router-dom";
import Layout from "@/components/Layout";
import { Skeleton } from "@/components/ui/skeleton";

type PageKind = "events" | "details" | "dashboard" | "leaderboard" | "form" | "login" | "payment";

export const LoadingRegion = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => (
  <div role="status" aria-label="Loading content" aria-busy="true" className={className}>
    <span className="sr-only">Loading content…</span>
    <div aria-hidden="true">{children}</div>
  </div>
);

const HeadingSkeleton = () => (
  <div className="mb-8 space-y-3">
    <Skeleton className="h-9 w-64 max-w-full" />
    <Skeleton className="h-5 w-96 max-w-full" />
  </div>
);

export const EventGridSkeleton = () => (
  <LoadingRegion>
    <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i} className="overflow-hidden rounded-lg border border-border bg-card">
          <Skeleton className="aspect-video w-full rounded-none" />
          <div className="space-y-4 p-5">
            <Skeleton className="h-5 w-20" />
            <Skeleton className="h-6 w-3/4" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
            <div className="flex justify-between gap-4 border-t border-border pt-4">
              <Skeleton className="h-5 w-24" /><Skeleton className="h-5 w-20" />
            </div>
            <Skeleton className="h-10 w-full" />
          </div>
        </div>
      ))}
    </div>
  </LoadingRegion>
);

const RowsSkeleton = () => (
  <div className="divide-y divide-border rounded-lg border border-border">
    {Array.from({ length: 5 }, (_, i) => (
      <div key={i} className="flex items-center gap-4 p-4 sm:p-6">
        <Skeleton className="h-10 w-10 shrink-0 rounded-full" />
        <div className="min-w-0 flex-1 space-y-2"><Skeleton className="h-5 w-2/3" /><Skeleton className="h-4 w-1/3" /></div>
        <Skeleton className="h-6 w-16 shrink-0" />
      </div>
    ))}
  </div>
);

export const PaymentSkeleton = () => (
  <LoadingRegion className="w-full space-y-4">
    <Skeleton className="mx-auto mb-4 h-20 w-20 rounded-full" />
    <Skeleton className="mx-auto h-7 w-64 max-w-full" />
    <Skeleton className="mx-auto mt-4 h-4 w-80 max-w-full" />
    <Skeleton className="mx-auto mt-3 h-4 w-56 max-w-full" />
  </LoadingRegion>
);

export const PageSkeleton = ({ kind = "events" }: { kind?: PageKind }) => (
  <LoadingRegion className={`container py-10 ${kind === "form" ? "max-w-3xl" : kind === "login" ? "max-w-md py-12" : ""}`}>
    <HeadingSkeleton />
    {kind === "dashboard" ? (
      <>
        <div className="mb-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="space-y-4 rounded-lg border border-border bg-card p-5">
              <Skeleton className="h-4 w-24 max-w-full" /><Skeleton className="h-8 w-20" /><Skeleton className="h-3 w-28 max-w-full" />
            </div>
          ))}
        </div>
        <RowsSkeleton />
      </>
    ) : kind === "details" ? (
      <>
        <div className="mb-10 grid gap-8 lg:grid-cols-3">
          <div className="space-y-5 lg:col-span-2">
            <Skeleton className="aspect-[16/7] w-full" /><Skeleton className="h-8 w-3/4" /><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-2/3" />
          </div>
          <div className="space-y-5 rounded-lg border border-border p-6">
            <Skeleton className="h-6 w-32" />
            {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-10 w-full" />)}
          </div>
        </div>
        <EventGridSkeleton />
      </>
    ) : kind === "leaderboard" ? <RowsSkeleton /> : kind === "form" || kind === "login" ? (
      <div className="space-y-6">
        {kind === "form" && <Skeleton className="h-40 w-full" />}
        {Array.from({ length: kind === "form" ? 5 : 2 }, (_, i) => (
          <div key={i} className="space-y-2"><Skeleton className="h-4 w-24" /><Skeleton className="h-11 w-full" /></div>
        ))}
        <Skeleton className="h-11 w-full" />
      </div>
    ) : kind === "payment" ? <PaymentSkeleton /> : <EventGridSkeleton />}
  </LoadingRegion>
);

export const RouteSkeleton = () => {
  const { pathname } = useLocation();
  if (pathname === "/login") return <div className="flex min-h-screen items-center"><PageSkeleton kind="login" /></div>;
  const kind: PageKind = pathname === "/admin" || pathname === "/organizer" ? "dashboard"
    : pathname === "/leaderboard" ? "leaderboard"
    : pathname === "/events/create" || pathname.endsWith("/edit") ? "form"
    : pathname.startsWith("/events/") ? "details"
    : pathname.startsWith("/payment/") ? "payment" : "events";
  return <Layout><PageSkeleton kind={kind} /></Layout>;
};