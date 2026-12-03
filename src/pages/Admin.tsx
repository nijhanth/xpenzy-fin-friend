import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ArrowLeft, RefreshCw, ShieldAlert } from "lucide-react";

type AdminUser = {
  id: string;
  email: string | null;
  name: string | null;
  created_at: string;
  last_sign_in_at: string | null;
  verified: boolean;
  is_admin: boolean;
  plan: "free" | "premium";
  billing_interval: "monthly" | null;
};
type Overview = { users: AdminUser[] };

const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—");

export default function Admin() {
  const [data, setData] = useState<Overview | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "denied" | "error">("loading");
  const [q, setQ] = useState("");

  const load = async () => {
    setState("loading");
    const { data, error } = await supabase.rpc("admin_overview");
    if (error) { setState(error.code === "42501" || /authorized/i.test(error.message) ? "denied" : "error"); return; }
    setData(data as unknown as Overview); setState("ok");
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
                    <td className="py-3 pr-3"><Badge variant={u.plan === "premium" ? "default" : "secondary"}>{u.plan === "premium" ? "Premium" : "Free"}</Badge></td>
                    <td className="py-3 pr-3">{u.billing_interval === "monthly" ? "Monthly" : "—"}</td>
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
