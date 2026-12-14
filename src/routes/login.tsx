import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
// import { lovable } from "@/integrations/lovable";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Nav } from "@/components/app/Nav";
import { toast } from "sonner";

export const Route = createFileRoute("/login")({ component: Login });

function Login() {
  const nav = useNavigate();
  const { user, loading } = useAuth();
  const [email, setEmail] = useState(""); const [pw, setPw] = useState(""); const [busy, setBusy] = useState(false);

  // TEMPORARY DEBUG: shows which Supabase project this site is connected to
  useEffect(() => {
    console.log("Env Supabase URL:", import.meta.env.VITE_SUPABASE_URL);
    console.log("Client Supabase URL:", (supabase as any).supabaseUrl);
  }, []);

  useEffect(() => { if (!loading && user) nav({ to: "/dashboard" }); }, [user, loading, nav]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password: pw,
    });
    setBusy(false);
    if (error) {
      console.error("Login error:", error);
      return toast.error(error.message);
    }
    toast.success("Welcome back!"); nav({ to: "/dashboard" });
  }

  // async function google() {
  //   const result = await lovable.auth.signInWithOAuth("google", {
  //     redirect_uri: `${window.location.origin}/dashboard`,
  //   });
  //   if (result.error) toast.error(result.error.message || "Google sign-in failed");
  // }

  return (
    <div className="min-h-screen">
      <Nav />
      <div className="max-w-md mx-auto px-4 py-16">
        <div className="glass rounded-2xl p-8" style={{ boxShadow: "var(--shadow-elegant)" }}>
          <h1 className="text-4xl mb-2">Welcome back</h1>
          <p className="text-sm text-muted-foreground mb-6">Sign in to keep building.</p>
          {/* <Button onClick={google} variant="outline" className="w-full bg-transparent mb-4">Continue with Google</Button>
          <div className="flex items-center gap-3 my-4 text-xs text-muted-foreground"><div className="flex-1 h-px bg-border" />or<div className="flex-1 h-px bg-border" /></div> */}
          <form onSubmit={onSubmit} className="space-y-4">
            <div><Label>Email</Label><Input type="email" required value={email} onChange={e=>setEmail(e.target.value)} /></div>
            <div>
              <Label>Password</Label>
              <Input type="password" required value={pw} onChange={e=>setPw(e.target.value)} />
              <div className="text-right mt-1">
                <Link to="/forgot-password" className="text-xs text-muted-foreground underline">Forgot password?</Link>
              </div>
            </div>
            <Button type="submit" disabled={busy} className="w-full btn-hero border-0">{busy?"Signing in...":"Sign in"}</Button>
          </form>
          <p className="text-sm text-muted-foreground text-center mt-6">No account? <Link to="/signup" className="text-foreground underline">Create one</Link></p>
        </div>
      </div>
    </div>
  );
}