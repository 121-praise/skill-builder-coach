import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/reset-password')({
  component: RouteComponent,
})

function RouteComponent() {
  return <div>Hello "/reset-password"!</div>
}
import { createFileRoute, useNavigate } from "@tanstack/react-router";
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
  const [pw, setPw] = useState(""); const [busy, setBusy] = useState(false); const [ready, setReady] = useState(false);

  useEffect(() => {
    // The link in the email logs the user in temporarily and fires PASSWORD_RECOVERY
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setReady(true);
    });
    supabase.auth.getSession().then(({ data }) => { if (data.session) setReady(true); });
    return () => sub.subscription.unsubscribe();
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success("Password updated!");
    nav({ to: "/dashboard" });
  }

  return (
    <div className="min-h-screen">
      <Nav />
      <div className="max-w-md mx-auto px-4 py-16">
        <div className="glass rounded-2xl p-8" style={{ boxShadow: "var(--shadow-elegant)" }}>
          <h1 className="text-4xl mb-2">Set a new password</h1>
          {ready ? (
            <form onSubmit={onSubmit} className="space-y-4 mt-6">
              <div><Label>New password</Label><Input type="password" minLength={6} required value={pw} onChange={e=>setPw(e.target.value)} /></div>
              <Button type="submit" disabled={busy} className="w-full btn-hero border-0">{busy?"Updating...":"Update password"}</Button>
            </form>
          ) : (
            <p className="text-sm text-muted-foreground mt-4">Open this page from the link in your reset email.</p>
          )}
        </div>
      </div>
    </div>
  );
}