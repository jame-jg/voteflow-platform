import { useCallback, useEffect, useState } from "react";
import { Check, Loader2, Save, Smartphone, WalletCards, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { formatPrice } from "@/lib/currency";
import type { Tables } from "@/integrations/supabase/types";

interface OrganizerRate {
  id: string;
  name: string;
  rate: number;
}

const statusClass = (status: string) => {
  if (status === "paid") return "bg-success/10 text-success";
  if (status === "rejected") return "bg-destructive/10 text-destructive";
  if (status === "approved") return "bg-accent/10 text-accent";
  return "bg-muted text-muted-foreground";
};

const AdminFinance = () => {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [defaultRate, setDefaultRate] = useState("10");
  const [organizers, setOrganizers] = useState<OrganizerRate[]>([]);
  const [rateDrafts, setRateDrafts] = useState<Record<string, string>>({});
  const [withdrawals, setWithdrawals] = useState<Tables<"withdrawal_requests">[]>([]);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [payingRequest, setPayingRequest] = useState<Tables<"withdrawal_requests"> | null>(null);
  const [payoutReference, setPayoutReference] = useState("");

  const loadFinance = useCallback(async () => {
    setLoading(true);
    const [settingsResult, rolesResult, profilesResult, withdrawalsResult] = await Promise.all([
      supabase.from("platform_settings").select("commission_rate").eq("id", "default").maybeSingle(),
      supabase.from("user_roles").select("user_id, role").in("role", ["organizer", "admin"]),
      supabase.from("profiles").select("user_id, full_name"),
      supabase.from("withdrawal_requests").select("*").order("requested_at", { ascending: false }),
    ]);

    const firstError = settingsResult.error || rolesResult.error || profilesResult.error || withdrawalsResult.error;
    if (firstError) {
      toast({ title: "Could not load financial controls", description: firstError.message, variant: "destructive" });
      setLoading(false);
      return;
    }

    setDefaultRate(String(settingsResult.data?.commission_rate ?? 10));
    setWithdrawals(withdrawalsResult.data || []);
    const profileNames = new Map((profilesResult.data || []).map((profile) => [profile.user_id, profile.full_name]));
    const organizerIds = [...new Set((rolesResult.data || []).map((role) => role.user_id))];
    const rates = await Promise.all(organizerIds.map(async (id) => {
      const { data, error } = await supabase.rpc("get_commission_rate", { p_organizer_id: id });
      if (error) throw error;
      return { id, name: profileNames.get(id) || `Organizer ${id.slice(0, 8)}`, rate: data };
    }));
    setOrganizers(rates);
    setRateDrafts(Object.fromEntries(rates.map((organizer) => [organizer.id, String(organizer.rate)])));
    setLoading(false);
  }, [toast]);

  useEffect(() => {
    loadFinance().catch((error: Error) => {
      toast({ title: "Could not load commission rates", description: error.message, variant: "destructive" });
      setLoading(false);
    });
  }, [loadFinance, toast]);

  const validRate = (value: string) => {
    const rate = Number(value);
    return value.trim() !== "" && Number.isFinite(rate) && rate >= 0 && rate <= 100;
  };

  const saveDefaultRate = async () => {
    if (!validRate(defaultRate)) {
      toast({ title: "Enter a commission from 0 to 100", variant: "destructive" });
      return;
    }
    setSavingKey("default");
    const { data: userData } = await supabase.auth.getUser();
    const { error } = await supabase.from("platform_settings").update({
      commission_rate: Number(defaultRate),
      updated_by: userData.user?.id,
      updated_at: new Date().toISOString(),
    }).eq("id", "default");
    setSavingKey(null);
    if (error) {
      toast({ title: "Could not save default rate", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: "Default commission saved", description: "Organizers without an individual rate will use this rate on new payments." });
  };

  const saveOrganizerRate = async (organizerId: string) => {
    const draft = rateDrafts[organizerId];
    if (!validRate(draft)) {
      toast({ title: "Enter a commission from 0 to 100", variant: "destructive" });
      return;
    }
    setSavingKey(organizerId);
    const { error } = await supabase.rpc("set_organizer_commission", {
      p_organizer_id: organizerId,
      p_commission_rate: Number(draft),
    });
    setSavingKey(null);
    if (error) {
      toast({ title: "Could not save organizer rate", description: error.message, variant: "destructive" });
      return;
    }
    setOrganizers((current) => current.map((item) => item.id === organizerId ? { ...item, rate: Number(draft) } : item));
    toast({ title: "Organizer commission saved", description: "The new rate applies to new payments only." });
  };

  const review = async (request: Tables<"withdrawal_requests">, action: "approved" | "rejected" | "paid", reference?: string) => {
    setReviewingId(request.id);
    const { error } = await supabase.rpc("review_withdrawal", {
      p_request_id: request.id,
      p_action: action,
      p_reference: reference,
    });
    setReviewingId(null);
    if (error) {
      toast({ title: "Could not update withdrawal", description: error.message, variant: "destructive" });
      return;
    }
    toast({
      title: action === "approved" ? "Withdrawal approved" : action === "paid" ? "Withdrawal marked paid" : "Withdrawal rejected",
      description: action === "approved" ? "Send the mobile-money payment, then record its reference." : undefined,
    });
    setPayingRequest(null);
    setPayoutReference("");
    await loadFinance();
  };

  const organizerName = (id: string) => organizers.find((organizer) => organizer.id === id)?.name || `Organizer ${id.slice(0, 8)}`;
  const pendingCount = withdrawals.filter((request) => request.status === "pending").length;

  if (loading) {
    return <div className="mt-8 grid gap-4 lg:grid-cols-2"><Skeleton className="h-72 w-full" /><Skeleton className="h-72 w-full" /></div>;
  }

  return (
    <section className="mt-8 rounded-xl border border-border bg-card shadow-card" aria-labelledby="finance-controls-title">
      <div className="border-b border-border px-6 py-5">
        <h2 id="finance-controls-title" className="flex items-center gap-2 font-display text-lg font-bold">
          <WalletCards className="h-5 w-5 text-accent" /> Commissions & withdrawals
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">Set negotiated rates and review manual mobile-money payouts.</p>
      </div>
      <Tabs defaultValue="withdrawals" className="p-6">
        <TabsList className="grid w-full grid-cols-2 sm:w-80">
          <TabsTrigger value="withdrawals">Withdrawals ({pendingCount})</TabsTrigger>
          <TabsTrigger value="commissions">Commission rates</TabsTrigger>
        </TabsList>

        <TabsContent value="withdrawals" className="mt-5">
          {withdrawals.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No withdrawal requests yet.</p>
          ) : (
            <div className="divide-y divide-border/50">
              {withdrawals.map((request) => (
                <div key={request.id} className="flex flex-col gap-4 py-5 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium">{organizerName(request.organizer_id)}</p>
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${statusClass(request.status)}`}>{request.status}</span>
                    </div>
                    <p className="mt-1 font-display text-xl font-bold">{formatPrice(request.amount, request.currency)}</p>
                    <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
                      <Smartphone className="h-4 w-4" /> {request.provider} · {request.account_name} · {request.account_number}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">Requested {new Date(request.requested_at).toLocaleString()}</p>
                    {request.payout_reference && <p className="mt-1 text-xs text-muted-foreground">Payout reference: {request.payout_reference}</p>}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {request.status === "pending" && (
                      <>
                        <Button variant="gold" size="sm" disabled={reviewingId === request.id} onClick={() => review(request, "approved")}>
                          {reviewingId === request.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Approve
                        </Button>
                        <Button variant="outline" size="sm" disabled={reviewingId === request.id} onClick={() => review(request, "rejected")}>
                          <X className="h-4 w-4" /> Reject
                        </Button>
                      </>
                    )}
                    {request.status === "approved" && (
                      <Button variant="gold" size="sm" onClick={() => setPayingRequest(request)}>Mark as paid</Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="commissions" className="mt-5">
          <div className="mb-6 flex flex-col gap-3 rounded-lg bg-muted/40 p-4 sm:flex-row sm:items-end">
            <div className="grid flex-1 gap-2">
              <Label htmlFor="default-commission">Default commission for new agreements (%)</Label>
              <Input id="default-commission" type="number" min="0" max="100" step="0.01" value={defaultRate} onChange={(event) => setDefaultRate(event.target.value)} />
              <p className="text-xs text-muted-foreground">An organizer-specific rate overrides this default on new payments.</p>
            </div>
            <Button variant="outline" onClick={saveDefaultRate} disabled={savingKey === "default"}>
              {savingKey === "default" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save default
            </Button>
          </div>

          {organizers.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No organizer accounts yet.</p>
          ) : (
            <div className="divide-y divide-border/50">
              {organizers.map((organizer) => (
                <div key={organizer.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-end sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <Label htmlFor={`rate-${organizer.id}`}>{organizer.name}</Label>
                    <div className="mt-2 flex items-center gap-2">
                      <Input id={`rate-${organizer.id}`} className="max-w-32" type="number" min="0" max="100" step="0.01" value={rateDrafts[organizer.id] ?? ""} onChange={(event) => setRateDrafts((current) => ({ ...current, [organizer.id]: event.target.value }))} />
                      <span className="text-sm text-muted-foreground">%</span>
                    </div>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => saveOrganizerRate(organizer.id)} disabled={savingKey === organizer.id}>
                    {savingKey === organizer.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save rate
                  </Button>
                </div>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={Boolean(payingRequest)} onOpenChange={(open) => { if (!open) { setPayingRequest(null); setPayoutReference(""); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm mobile-money payout</DialogTitle>
            <DialogDescription>
              Only mark this paid after you have sent {payingRequest ? formatPrice(payingRequest.amount, payingRequest.currency) : "the money"} to {payingRequest?.account_number}.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="payout-reference">Mobile-money transaction reference</Label>
            <Input id="payout-reference" value={payoutReference} onChange={(event) => setPayoutReference(event.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="gold" disabled={payoutReference.trim().length < 3 || reviewingId === payingRequest?.id} onClick={() => payingRequest && review(payingRequest, "paid", payoutReference)}>
              {reviewingId === payingRequest?.id && <Loader2 className="h-4 w-4 animate-spin" />} Mark as paid
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
};

export default AdminFinance;
