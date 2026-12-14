import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Nav } from "@/components/app/Nav";
import { toast } from "sonner";

export const Route = createFileRoute("/signup")({ component: Signup });

function Signup() {
  const nav = useNavigate();
  const { user, loading } = useAuth();
  const [name, setName] = useState(""); const [email, setEmail] = useState(""); const [pw, setPw] = useState(""); const [busy, setBusy] = useState(false);

  useEffect(() => { if (!loading && user) nav({ to: "/dashboard" }); }, [user, loading, nav]);

 async function onSubmit(e: React.FormEvent) {
  e.preventDefault(); setBusy(true);
  const { data, error } = await supabase.auth.signUp({
    email, password: pw,
    options: { emailRedirectTo: `${window.location.origin}/dashboard`, data: { display_name: name } },
  });
  setBusy(false);
  if (error) return toast.error(error.message);

  // Email already registered: Supabase returns a user with no identities
  if (data.user && data.user.identities?.length === 0) {
    return toast.error("This email is already registered. Try signing in or resetting your password.");
  }

  // Email confirmation required: no session yet
  if (!data.session) {
    return toast.success("Account created. Check your email to confirm, then sign in.");
  }

  toast.success("Account created!");
  nav({ to: "/dashboard" });
}

  return (
    <div className="min-h-screen">
      <Nav />
      <div className="max-w-md mx-auto px-4 py-16">
        <div className="glass rounded-2xl p-8" style={{ boxShadow: "var(--shadow-elegant)" }}>
          <h1 className="text-4xl mb-2">Create your account</h1>
          <p className="text-sm text-muted-foreground mb-6">Start building in under a minute.</p>
          <form onSubmit={onSubmit} className="space-y-4">
            <div><Label>Name</Label><Input value={name} onChange={e=>setName(e.target.value)} required/></div>
            <div><Label>Email</Label><Input type="email" value={email} onChange={e=>setEmail(e.target.value)} required/></div>
            <div><Label>Password</Label><Input type="password" minLength={6} value={pw} onChange={e=>setPw(e.target.value)} required/></div>
            <Button type="submit" disabled={busy} className="w-full btn-hero border-0">{busy?"Creating...":"Create account"}</Button>
          </form>
          <p className="text-sm text-muted-foreground text-center mt-6">Already have an account? <Link to="/login" className="text-foreground underline">Sign in</Link></p>
        </div>
      </div>
    </div>
  );
}