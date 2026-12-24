import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowLeft, Download, RefreshCw, ShieldAlert } from "lucide-react";
import { downloadPaymentInvoice } from "@/lib/paymentInvoice";
import { toast } from "sonner";

type AdminUser = {
  id: string;
  email: string | null;
  name: string | null;
  created_at: string;
  last_sign_in_at: string | null;
  verified: boolean;
  is_admin: boolean;
  plan: "free" | "standard" | "premium";
  billing_interval: "monthly" | "quarterly" | null;
};
type Overview = { users: AdminUser[] };
type PaymentOrder = { id: string; email: string | null; plan: string; billing_months: number; amount_paise: number; regular_amount_paise: number; discount_source: string; status: string; payment_method: string | null; razorpay_payment_id: string | null; razorpay_order_id: string | null; paid_at: string | null; period_start: string | null; period_end: string | null; created_at: string };
type PriceLock = { id: string; email: string | null; offer_name: string; standard_price_inr: number; premium_price_inr: number; status: string; locked_at: string };
type PlanLimit = { plan: "free" | "standard" | "premium"; feature_key: string; is_included: boolean; is_enabled: boolean; counting_method: string; monthly_limit: number | null; record_limit: number | null; is_unlimited: boolean };
const featureNames: Record<string, string> = { expenses: "Expense", income: "Income", "savings-goals": "Savings Goals", "investment-tracking": "Investments", budgets: "Budgets", "financial-notes": "Reminders", "account-tracking": "Accounts / Wallets", "recurring-transactions": "Recurring Transactions", "subscription-tracker": "Subscription Tracker", "calendar-reminders": "Financial Calendar", "ai-insights": "AI Tokens", "split-bills": "Split Bills", "backup-restore": "Backup & Restore", "google-drive-backup": "Google Drive Backup", "offline-mode": "Offline Mode", "push-notifications": "Push Notifications", "email-auto-add": "Email Auto-add", "lend-borrow": "Lend & Borrow", "no-ads": "No Ads" };

const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "—");

export default function Admin() {
  const [data, setData] = useState<Overview | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "denied" | "error">("loading");
  const [q, setQ] = useState("");
  const [limits, setLimits] = useState<PlanLimit[]>([]);
  const [saving, setSaving] = useState(false);
  const [overrideUser, setOverrideUser] = useState("");
  const [overrideFeature, setOverrideFeature] = useState("expenses");
  const [overrideLimit, setOverrideLimit] = useState("");
  const [priceLocks, setPriceLocks] = useState<PriceLock[]>([]);
  const [payments, setPayments] = useState<PaymentOrder[]>([]);

  const load = async () => {
    setState("loading");
    const { data, error } = await supabase.rpc("admin_overview");
    if (error) { setState(error.code === "42501" || /authorized/i.test(error.message) ? "denied" : "error"); return; }
    setData(data as unknown as Overview); setState("ok");
    const { data: planLimits, error: limitsError } = await supabase.from("subscription_plan_features").select("plan,feature_key,is_included,is_enabled,counting_method,monthly_limit,record_limit,is_unlimited");
    if (limitsError) { toast.error("Couldn't load plan limits. Apply the plan limits migration first."); return; }
    setLimits((planLimits ?? []) as PlanLimit[]);
    const { data: locks } = await supabase.from("paid_plan_interests" as never)
      .select("id, email, offer_name, standard_price_inr, premium_price_inr, status, locked_at")
      .order("locked_at", { ascending: false }).limit(200);
    setPriceLocks(((locks ?? []) as unknown as PriceLock[]).map(lock => ({ ...lock, standard_price_inr: Number(lock.standard_price_inr), premium_price_inr: Number(lock.premium_price_inr) })));
    const { data: paymentRows } = await supabase.from("payment_orders" as never)
      .select("id, email, plan, billing_months, amount_paise, regular_amount_paise, discount_source, status, payment_method, razorpay_payment_id, razorpay_order_id, paid_at, period_start, period_end, invoice_number, created_at")
      .order("created_at", { ascending: false }).limit(200);
    setPayments((paymentRows ?? []) as unknown as PaymentOrder[]);
  };
  useEffect(() => { load(); }, []);

  const users = useMemo(() => (data?.users ?? []).filter(u =>
    `${u.email ?? ""} ${u.name ?? ""} ${u.plan}`.toLowerCase().includes(q.toLowerCase())), [data, q]);

  if (state === "denied") return (
    <div className="min-h-screen bg-background flex items-center justify-center p-6">
      <Card className="max-w-sm text-center"><CardContent className="pt-6 space-y-4">
        <ShieldAlert className="mx-auto h-10 w-10 text-destructive" />
        <h1 className="text-xl font-semibold">Admins only</h1>
        <p className="text-muted-foreground text-sm">Your account doesn't have access to the admin panel.</p>
        <Button asChild><Link to="/app">Back to Xpenzy</Link></Button>
      </CardContent></Card>
    </div>
  );

  return (
    <div className="min-h-screen bg-background pt-[env(safe-area-inset-top)]">
      <header className="border-b bg-card">
        <div className="mx-auto max-w-6xl flex items-center justify-between gap-3 p-4">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" asChild aria-label="Back to app"><Link to="/app"><ArrowLeft className="h-5 w-5" /></Link></Button>
            <div><h1 className="text-xl font-semibold">Xpenzy Admin</h1><p className="text-xs text-muted-foreground">User accounts and membership plans</p></div>
          </div>
          <Button variant="outline" size="sm" onClick={load} disabled={state === "loading"}>
            <RefreshCw className={`h-4 w-4 mr-2 ${state === "loading" ? "animate-spin" : ""}`} />Refresh
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl p-4 space-y-6">
        {state === "error" && <Card><CardContent className="pt-6 flex items-center justify-between"><span>Couldn't load admin data.</span><Button size="sm" onClick={load}>Try again</Button></CardContent></Card>}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[["Total users", data?.users.length ?? 0], ["Premium", (data?.users ?? []).filter(u => u.plan === "premium").length], ["Free", (data?.users ?? []).filter(u => u.plan === "free").length], ["Joined last 7 days", (data?.users ?? []).filter(u => Date.now() - new Date(u.created_at).getTime() < 7*864e5).length]].map(([label, value]) => (
            <Card key={label as string}><CardContent className="pt-5"><p className="text-2xl font-bold">{value as number}</p><p className="text-sm text-muted-foreground">{label as string}</p></CardContent></Card>
          ))}
        </div>
        <Card>
        <CardHeader><CardTitle className="text-base">Plan &amp; Feature Limits</CardTitle><p className="text-sm text-muted-foreground">Configure Free, Standard, and Premium access independently. Changes affect plan settings, not existing user plans.</p></CardHeader>
          <CardContent className="space-y-6">
            {Object.entries(featureNames).map(([key, name]) => <section key={key} className="rounded-lg border p-4 space-y-4">
              <h3 className="font-medium">{name}</h3><div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {(["free", "standard", "premium"] as const).map(plan => { const row = limits.find(item => item.feature_key === key && item.plan === plan); if (!row) return <p key={plan} className="text-sm text-muted-foreground">{plan === "free" ? "Free" : plan === "standard" ? "Standard" : "Premium"}: feature not in catalog</p>; return <div key={plan} className="space-y-3 rounded-md bg-muted/40 p-3">
                  <div className="flex items-center justify-between"><Label className="capitalize">{plan}</Label><Switch checked={row.is_enabled} onCheckedChange={checked => updateLimit(plan, key, { is_enabled: checked, is_included: checked })} aria-label={`${plan} ${name} enabled`} /></div>
                  <Select value={row.counting_method} onValueChange={value => updateLimit(plan, key, { counting_method: value })}><SelectTrigger><SelectValue placeholder="Counting method" /></SelectTrigger><SelectContent><SelectItem value="none">Access only</SelectItem><SelectItem value="monthly">Monthly usage</SelectItem><SelectItem value="active">Active records</SelectItem><SelectItem value="total">Total records</SelectItem></SelectContent></Select>
                  <div className="flex items-center gap-2"><Switch checked={row.is_unlimited} onCheckedChange={checked => updateLimit(plan, key, { is_unlimited: checked })} aria-label={`${plan} ${name} unlimited`} /><Label>Unlimited</Label></div>
                  {!row.is_unlimited && row.counting_method !== "none" && <Input type="number" min="0" value={row.counting_method === "monthly" ? row.monthly_limit ?? "" : row.record_limit ?? ""} placeholder="Set limit" onChange={event => { const value = event.target.value === "" ? null : Number(event.target.value); updateLimit(plan, key, row.counting_method === "monthly" ? { monthly_limit: value } : { record_limit: value }); }} aria-label={`${plan} ${name} limit`} />}
                </div>; })}
              </div>
            </section>)}
            <Button onClick={saveLimits} disabled={saving || limits.length === 0}>{saving ? "Saving…" : "Save plan limits"}</Button>
          </CardContent>
        </Card>
        <Card><CardHeader><CardTitle className="text-base">Custom user limit</CardTitle></CardHeader><CardContent className="grid gap-3 md:grid-cols-4">
          <Select value={overrideUser} onValueChange={setOverrideUser}><SelectTrigger><SelectValue placeholder="Select user" /></SelectTrigger><SelectContent>{(data?.users ?? []).map(user => <SelectItem key={user.id} value={user.id}>{user.name || user.email || user.id}</SelectItem>)}</SelectContent></Select>
          <Select value={overrideFeature} onValueChange={setOverrideFeature}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{Object.entries(featureNames).map(([key, name]) => <SelectItem key={key} value={key}>{name}</SelectItem>)}</SelectContent></Select>
          <Input type="number" min="0" value={overrideLimit} onChange={event => setOverrideLimit(event.target.value)} placeholder="Custom limit" aria-label="Custom user limit" />
          <Button onClick={saveOverride}>Save override</Button>
        </CardContent></Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Christmas price locks ({priceLocks.length})</CardTitle><p className="text-sm text-muted-foreground">Notify-me users who locked Standard ₹29 / Premium ₹71 before 1 Jan 2027. They pay this price first time when payments open; renewal is regular.</p></CardHeader>
          <CardContent className="overflow-x-auto">
            {priceLocks.length === 0 ? <p className="text-sm text-muted-foreground">No price locks yet.</p> : (
              <table className="w-full text-sm">
                <thead className="text-left text-muted-foreground"><tr className="border-b"><th className="py-2 pr-3 font-medium">User</th><th className="py-2 pr-3 font-medium">Locked price</th><th className="py-2 pr-3 font-medium">Status</th><th className="py-2 font-medium">Locked on</th></tr></thead>
                <tbody>{priceLocks.map(lock => (
                  <tr key={lock.id} className="border-b last:border-0">
                    <td className="py-3 pr-3">{lock.email || "—"}</td>
                    <td className="py-3 pr-3">Standard ₹{lock.standard_price_inr} · Premium ₹{lock.premium_price_inr}</td>
                    <td className="py-3 pr-3"><Badge variant="secondary">{lock.status}</Badge></td>
                    <td className="py-3 whitespace-nowrap">{fmt(lock.locked_at)}</td>
                  </tr>))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Payments ({payments.length})</CardTitle><p className="text-sm text-muted-foreground">Razorpay one-time payments, newest first. Collected (paid): ₹{payments.filter(pay => pay.status === "paid").reduce((sum, pay) => sum + pay.amount_paise, 0) / 100} from {payments.filter(pay => pay.status === "paid").length} payments. Manual renewal, no autopay.</p></CardHeader>
          <CardContent className="overflow-x-auto">
            {payments.length === 0 ? <p className="text-sm text-muted-foreground">No payments yet.</p> : (
              <table className="w-full text-sm">
                <thead className="text-left text-muted-foreground"><tr className="border-b"><th className="py-2 pr-3 font-medium">User</th><th className="py-2 pr-3 font-medium">Plan</th><th className="py-2 pr-3 font-medium">Amount</th><th className="py-2 pr-3 font-medium">Status</th><th className="py-2 pr-3 font-medium">Method</th><th className="py-2 pr-3 font-medium">Date / active till</th><th className="py-2 font-medium">Invoice</th></tr></thead>
                <tbody>{payments.map(pay => (
                  <tr key={pay.id} className="border-b last:border-0">
                    <td className="py-3 pr-3">{pay.email || "—"}</td>
                    <td className="py-3 pr-3 capitalize">{pay.plan} · {pay.billing_months === 3 ? "3 months" : "1 month"}{pay.discount_source !== "regular" ? ` · ${pay.discount_source === "price_lock" ? "Christmas price locked" : pay.discount_source === "new_member" ? "new-member offer" : "festival"}` : ""}</td>
                    <td className="py-3 pr-3">₹{pay.amount_paise / 100}{pay.regular_amount_paise !== pay.amount_paise ? <span className="text-muted-foreground line-through ml-1">₹{pay.regular_amount_paise / 100}</span> : null}</td>
                    <td className="py-3 pr-3"><Badge variant={pay.status === "paid" ? "default" : "secondary"} className="capitalize">{pay.status}</Badge></td>
                    <td className="py-3 pr-3 uppercase">{pay.payment_method || "—"}</td>
                    <td className="py-3 pr-3 whitespace-nowrap">{fmt(pay.paid_at ?? pay.created_at)}{pay.period_end ? ` · till ${fmt(pay.period_end)}` : ""}</td>
                    <td className="py-3">{pay.status === "paid" ? <Button size="sm" variant="outline" onClick={() => downloadPaymentInvoice(pay, pay.email).catch(() => toast.error("Could not make the invoice PDF."))}><Download className="mr-1.5 h-3.5 w-3.5" />Invoice</Button> : "—"}</td>
                  </tr>))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
            <CardTitle className="text-base">Users ({users.length})</CardTitle>
            <Input placeholder="Search name or email" value={q} onChange={e => setQ(e.target.value)} className="max-w-xs" aria-label="Search users" />
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground"><tr className="border-b">
                <th className="py-2 pr-3 font-medium">User</th><th className="py-2 pr-3 font-medium">Status</th>
                <th className="py-2 pr-3 font-medium">Plan</th><th className="py-2 pr-3 font-medium">Billing</th>
                <th className="py-2 pr-3 font-medium">Joined</th><th className="py-2 font-medium">Last sign-in</th>
              </tr></thead>
              <tbody>
                {users.map(u => (
                  <tr key={u.id} className="border-b last:border-0">
                    <td className="py-3 pr-3"><div className="font-medium">{u.name || "—"}</div><div className="text-xs text-muted-foreground">{u.email || "—"}</div></td>
                    <td className="py-3 pr-3 space-x-1">
                      <Badge variant={u.verified ? "default" : "secondary"}>{u.verified ? "Verified" : "Unverified"}</Badge>
                      {u.is_admin && <Badge variant="outline">Admin</Badge>}
                    </td>
                    <td className="py-3 pr-3"><Badge variant={u.plan === "premium" ? "default" : "secondary"}>{u.plan === "free" ? "Free" : u.plan === "standard" ? "Standard" : "Premium"}</Badge></td>
                    <td className="py-3 pr-3">{u.billing_interval === "monthly" ? "Monthly" : u.billing_interval === "quarterly" ? "Every 3 months" : "—"}</td>
                    <td className="py-3 pr-3 whitespace-nowrap">{fmt(u.created_at)}</td>
                    <td className="py-3 whitespace-nowrap">{fmt(u.last_sign_in_at)}</td>
                  </tr>
                ))}
                {state === "ok" && users.length === 0 && <tr><td colSpan={6} className="py-6 text-center text-muted-foreground">No users found.</td></tr>}
              </tbody>
            </table>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}

  const updateLimit = (plan: "free" | "standard" | "premium", key: string, changes: Partial<PlanLimit>) => setLimits(rows => rows.map(row => row.plan === plan && row.feature_key === key ? { ...row, ...changes } : row));
  const saveLimits = async () => {
    setSaving(true);
    const { error } = await supabase.from("subscription_plan_features").upsert(limits.map(({ plan, feature_key, is_included, is_enabled, counting_method, monthly_limit, record_limit, is_unlimited }) => ({ plan, feature_key, is_included, is_enabled, counting_method, monthly_limit, record_limit, is_unlimited })), { onConflict: "plan,feature_key" });
    setSaving(false);
    if (error) toast.error(error.message); else toast.success("Plan limits saved");
  };
  const saveOverride = async () => {
    const feature = limits.find(item => item.feature_key === overrideFeature && item.plan === "free");
    if (!overrideUser || !feature || !overrideLimit || Number(overrideLimit) < 0) { toast.error("Choose a user and enter a valid limit"); return; }
    const value = Number(overrideLimit);
    const { error } = await supabase.from("user_feature_overrides").upsert({ user_id: overrideUser, feature_key: overrideFeature, monthly_limit: feature.counting_method === "monthly" ? value : null, record_limit: feature.counting_method === "monthly" ? null : value, is_enabled: true, is_unlimited: false }, { onConflict: "user_id,feature_key" });
    if (error) toast.error(error.message); else toast.success("User override saved");
  };
