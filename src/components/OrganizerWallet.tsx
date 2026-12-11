import { useCallback, useEffect, useState } from "react";
import { Loader2, Smartphone, WalletCards } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { CURRENCIES, formatPrice } from "@/lib/currency";
import { canWithdraw } from "@/lib/finance";
import type { Tables } from "@/integrations/supabase/types";

interface OrganizerWalletProps {
  eventCurrencies: string[];
}

interface Finance {
  gross_amount: number;
  commission_amount: number;
  net_amount: number;
  pending_amount: number;
  paid_amount: number;
  available_amount: number;
  commission_rate: number;
}

const emptyFinance: Finance = {
  gross_amount: 0,
  commission_amount: 0,
  net_amount: 0,
  pending_amount: 0,
  paid_amount: 0,
  available_amount: 0,
  commission_rate: 10,
};

const statusClass = (status: string) => {
  if (status === "paid") return "bg-success/10 text-success";
  if (status === "rejected") return "bg-destructive/10 text-destructive";
  if (status === "approved") return "bg-accent/10 text-accent";
  return "bg-muted text-muted-foreground";
};

const OrganizerWallet = ({ eventCurrencies }: OrganizerWalletProps) => {
  const { toast } = useToast();
  const [currency, setCurrency] = useState(eventCurrencies[0] || "NGN");
  const [finance, setFinance] = useState<Finance>(emptyFinance);
  const [withdrawals, setWithdrawals] = useState<Tables<"withdrawal_requests">[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [amount, setAmount] = useState("");
  const [accountName, setAccountName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [provider, setProvider] = useState("");

  const loadWallet = useCallback(async () => {
    setLoading(true);
    const [financeResult, withdrawalsResult] = await Promise.all([
      supabase.rpc("get_organizer_finance", { p_currency: currency }),
      supabase.from("withdrawal_requests").select("*").eq("currency", currency).order("requested_at", { ascending: false }),
    ]);

    if (financeResult.error) {
      toast({ title: "Could not load earnings", description: financeResult.error.message, variant: "destructive" });
    } else {
      setFinance(financeResult.data?.[0] || { ...emptyFinance, commission_rate: 10 });
    }
    if (withdrawalsResult.error) {
      toast({ title: "Could not load withdrawals", description: withdrawalsResult.error.message, variant: "destructive" });
    } else {
      setWithdrawals(withdrawalsResult.data || []);
    }
    setLoading(false);
  }, [currency, toast]);

  useEffect(() => { void loadWallet(); }, [loadWallet]);

  useEffect(() => {
    if (eventCurrencies.length > 0 && !eventCurrencies.includes(currency)) setCurrency(eventCurrencies[0]);
  }, [eventCurrencies, currency]);

  const requestWithdrawal = async () => {
    const requestedAmount = Number(amount);
    if (!canWithdraw(requestedAmount, finance.available_amount)) {
      toast({ title: "Check the amount", description: "Enter a whole amount within your available balance.", variant: "destructive" });
      return;
    }
    if (accountName.trim().length < 2 || accountNumber.trim().length < 5 || provider.trim().length < 2) {
      toast({ title: "Complete your mobile-money details", variant: "destructive" });
      return;
    }

    setSubmitting(true);
    const { error } = await supabase.rpc("request_withdrawal", {
      p_amount: requestedAmount,
      p_currency: currency,
      p_payout_method: "mobile_money",
      p_account_name: accountName,
      p_account_number: accountNumber,
      p_provider: provider,
    });
    setSubmitting(false);

    if (error) {
      toast({ title: "Withdrawal request failed", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: "Withdrawal requested", description: "The admin can now review your request and send your mobile-money payout." });
    setDialogOpen(false);
    setAmount("");
    await loadWallet();
  };

  const currencyOptions = CURRENCIES.map((item) => item.code);
  const cards = [
    { label: "Gross sales", value: finance.gross_amount },
    { label: "Platform commission", value: finance.commission_amount },
    { label: "Pending / approved", value: finance.pending_amount },
    { label: "Available to withdraw", value: finance.available_amount },
  ];

  return (
    <section className="mb-8 rounded-xl border border-border bg-card shadow-card" aria-labelledby="wallet-title">
      <div className="flex flex-col gap-4 border-b border-border px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id="wallet-title" className="flex items-center gap-2 font-display text-lg font-bold">
            <WalletCards className="h-5 w-5 text-accent" /> Earnings & withdrawals
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">Your negotiated commission: {finance.commission_rate}% per successful payment</p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Select value={currency} onValueChange={setCurrency}>
            <SelectTrigger className="w-full sm:w-28" aria-label="Wallet currency"><SelectValue /></SelectTrigger>
            <SelectContent>
              {currencyOptions.map((code) => <SelectItem key={code} value={code}>{code}</SelectItem>)}
            </SelectContent>
          </Select>
          <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
            <DialogTrigger asChild>
              <Button variant="gold" disabled={finance.available_amount <= 0}>Request withdrawal</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Request a mobile-money payout</DialogTitle>
                <DialogDescription>
                  Up to {formatPrice(finance.available_amount, currency)} is available. The admin will review the request before sending money.
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-4">
                <div className="grid gap-2">
                  <Label htmlFor="withdrawal-amount">Amount ({currency})</Label>
                  <Input id="withdrawal-amount" type="number" min="1" step="1" max={finance.available_amount} value={amount} onChange={(e) => setAmount(e.target.value)} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="momo-name">Mobile-money account name</Label>
                  <Input id="momo-name" autoComplete="name" value={accountName} onChange={(e) => setAccountName(e.target.value)} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="momo-number">Mobile-money number</Label>
                  <Input id="momo-number" type="tel" autoComplete="tel" value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="momo-provider">Mobile-money provider</Label>
                  <Input id="momo-provider" placeholder="MTN, Telecel, or AirtelTigo" value={provider} onChange={(e) => setProvider(e.target.value)} />
                </div>
              </div>
              <DialogFooter>
                <Button variant="gold" onClick={requestWithdrawal} disabled={submitting}>
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />} Submit request
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {loading ? (
        <div className="grid gap-4 p-6 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((item) => <Skeleton key={item} className="h-20 w-full" />)}
        </div>
      ) : (
        <>
          <div className="grid gap-4 p-6 sm:grid-cols-2 lg:grid-cols-4">
            {cards.map((card) => (
              <div key={card.label} className="rounded-lg bg-muted/40 p-4">
                <p className="text-xs text-muted-foreground">{card.label}</p>
                <p className="mt-2 font-display text-xl font-bold">{formatPrice(card.value, currency)}</p>
              </div>
            ))}
          </div>
          <div className="border-t border-border px-6 py-4">
            <h3 className="mb-3 text-sm font-semibold">Withdrawal history</h3>
            {withdrawals.length === 0 ? (
              <p className="py-4 text-sm text-muted-foreground">No withdrawal requests in {currency} yet.</p>
            ) : (
              <div className="divide-y divide-border/50">
                {withdrawals.map((withdrawal) => (
                  <div key={withdrawal.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="font-medium">{formatPrice(withdrawal.amount, withdrawal.currency)}</p>
                      <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                        <Smartphone className="h-3 w-3" /> {withdrawal.provider} · {withdrawal.account_number}
                      </p>
                      {withdrawal.admin_note && <p className="mt-1 text-xs text-muted-foreground">{withdrawal.admin_note}</p>}
                    </div>
                    <span className={`w-fit rounded-full px-3 py-1 text-xs font-medium capitalize ${statusClass(withdrawal.status)}`}>
                      {withdrawal.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
};

export default OrganizerWallet;
