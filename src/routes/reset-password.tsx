import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Nav } from "@/components/app/Nav";
import { toast } from "sonner";

export const Route = createFileRoute("/reset-password")({ component: ResetPassword });

function ResetPassword() {
  const nav = useNavigate();
  const [pw, setPw] = useState(""); const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY" || (event === "SIGNED_IN" && session)) setReady(true);
    });
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) setReady(true);
      setChecked(true);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (pw.length < 6) return toast.error("Password must be at least 6 characters");
    if (pw !== pw2) return toast.error("Passwords don't match");
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success("Password updated. Sign in with your new password.");
    await supabase.auth.signOut();
    nav({ to: "/login" });
  }

  return (
    <div className="min-h-screen">
      <Nav />
      <div className="max-w-md mx-auto px-4 py-16">
        <div className="glass rounded-2xl p-8" style={{ boxShadow: "var(--shadow-elegant)" }}>
          <h1 className="text-4xl mb-2">Set a new password</h1>
          {ready ? (
            <form onSubmit={onSubmit} className="space-y-4 mt-6">
              <div><Label>New password</Label><Input type="password" required value={pw} onChange={e=>setPw(e.target.value)} /></div>
              <div><Label>Confirm password</Label><Input type="password" required value={pw2} onChange={e=>setPw2(e.target.value)} /></div>
              <Button type="submit" disabled={busy} className="w-full btn-hero border-0">{busy?"Updating...":"Update password"}</Button>
            </form>
          ) : checked ? (
            <p className="text-sm text-muted-foreground mt-4">
              This link is invalid or has expired. <Link to="/forgot-password" className="text-foreground underline">Request a new one</Link>.
            </p>
          ) : (
            <p className="text-sm text-muted-foreground mt-4">Checking your link...</p>
          )}
        </div>
      </div>
    </div>
  );
}