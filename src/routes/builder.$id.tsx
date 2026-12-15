import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Nav } from "@/components/app/Nav";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { ResumePreview, type ResumeData } from "@/components/app/ResumePreview";
import { toast } from "sonner";
import { Wand2, Sparkles, Plus, Trash2, Download, Save, Target, Link2 } from "lucide-react";
import jsPDF from "jspdf";
import html2canvas from "html2canvas";

export const Route = createFileRoute("/builder/$id")({ component: Builder });

/* ---------- Types ---------- */
type Project = { name: string; link: string; description: string };
type Certificate = { name: string; issuer: string; year: string; link: string };
// Extends your existing ResumeData with the two new sections.
// Projects and certificates are stored inside the same `data` JSON column,
// so no database change is needed.
type FullResume = ResumeData & { projects: Project[]; certificates: Certificate[] };

const empty: FullResume = {
  personal: { name: "", email: "", phone: "", location: "", summary: "" },
  experience: [],
  education: [],
  skills: [],
  projects: [],
  certificates: [],
};

/* ---------- Link helpers ---------- */
function normalizeUrl(u: string) {
  const t = (u || "").trim();
  if (!t) return "";
  return /^https?:\/\//i.test(t) ? t : `https://${t}`;
}
function isValidUrl(u: string) {
  if (!u.trim()) return true; // empty is allowed
  try {
    const url = new URL(normalizeUrl(u));
    return url.hostname.includes(".");
  } catch {
    return false;
  }
}

function Builder() {
  const { id } = Route.useParams();
  const nav = useNavigate();
  const { user, loading } = useAuth();

  const [data, setData] = useState<FullResume>(empty);
  const [meta, setMeta] = useState({
    title: "",
    country: "Nigeria",
    target_role: "",
    paid: false,
    ats_score: null as number | null,
  });

  const [busy, setBusy] = useState<string | null>(null);
  const [skillsInput, setSkillsInput] = useState("");
  // Optional instruction the user can give the AI, e.g. "make it shorter" or "focus on React"
  const [aiInstruction, setAiInstruction] = useState("");
  const [scoreReport, setScoreReport] = useState<{
    score: number;
    strengths: string[];
    improvements: string[];
  } | null>(null);

  const previewRef = useRef<HTMLDivElement>(null);

  useEffect(() => { if (!loading && !user) nav({ to: "/login" }); }, [user, loading, nav]);
  useEffect(() => { if (user) load(); }, [user, id]);

  /* ---------- Load / Save ---------- */
  async function load() {
    const { data: r, error } = await supabase.from("resumes").select("*").eq("id", id).single();
    if (error) return toast.error(error.message);

    const saved = (r.data as any) || {};
    setData({
      ...empty,
      ...saved,
      personal: { ...empty.personal, ...(saved.personal || {}) },
      experience: saved.experience || [],
      education: saved.education || [],
      skills: saved.skills || [],
      projects: saved.projects || [],
      certificates: saved.certificates || [],
    });
    setMeta({
      title: r.title,
      country: r.country,
      target_role: r.target_role || "",
      paid: r.paid,
      ats_score: r.ats_score,
    });
    setSkillsInput((saved.skills || []).join(", "));
  }

  async function save() {
    // Check every link before saving
    const badProject = data.projects.find(p => !isValidUrl(p.link));
    const badCert = data.certificates.find(c => !isValidUrl(c.link));
    if (badProject) return toast.error(`Check the link for project "${badProject.name || "Untitled"}"`);
    if (badCert) return toast.error(`Check the link for certificate "${badCert.name || "Untitled"}"`);

    setBusy("save");
    const skills = skillsInput.split(",").map(s => s.trim()).filter(Boolean);
    const next: FullResume = {
      ...data,
      skills,
      projects: data.projects.map(p => ({ ...p, link: normalizeUrl(p.link) })),
      certificates: data.certificates.map(c => ({ ...c, link: normalizeUrl(c.link) })),
    };

    const { error } = await supabase.from("resumes").update({
      data: next as any,
      title: meta.title,
      country: meta.country,
      target_role: meta.target_role,
    }).eq("id", id);

    setBusy(null);
    if (error) return toast.error(error.message);
    setData(next);
    toast.success("Resume saved successfully");
  }

  /* ---------- AI ---------- */
  // `instruction` is sent along with every AI request. Your edge function can use it
  // (see the note after this code) so users can say how they want the text changed.
  async function callAI(mode: string, payload: any) {
  const { data: r, error } = await supabase.functions.invoke("ai-resume", {
    body: {
      mode,
      payload: { ...payload, instruction: aiInstruction.trim() || undefined },
    },
  });
  if (error) {
    let msg = error.message;
    try {
      const body = await (error as any).context?.json?.();
      if (body?.error) msg = body.error;
    } catch { /* keep the default message */ }
    throw new Error(msg);
  }
  if (r?.error) throw new Error(r.error);
  return r;
}

async function score() {
  if (!meta.target_role) return toast.error("Please set your target role first");

  setBusy("score");
  try {
    const resumeToScore = {
      ...data,
      skills: skillsInput.split(",").map(s => s.trim()).filter(Boolean),
    };

    let r = await callAI("score", {
      resume: resumeToScore,
      target_role: meta.target_role,
      country: meta.country,
    });

    // If the function sent the JSON back as text, parse it
    if (r && typeof r.text === "string" && r.score == null) {
      try { r = JSON.parse(r.text.replace(/```json|```/g, "").trim()); } catch { /* handled below */ }
    }

    const value = Math.round(Number(r?.score));
    if (!Number.isFinite(value)) {
      console.error("Unexpected score response:", r);
      throw new Error("The AI didn't return a score. Please try again.");
    }

    const report = {
      score: Math.max(0, Math.min(100, value)),
      strengths: Array.isArray(r.strengths) ? r.strengths : [],
      improvements: Array.isArray(r.improvements) ? r.improvements : [],
    };

    setScoreReport(report);
    await supabase.from("resumes").update({ ats_score: report.score }).eq("id", id);
    setMeta(m => ({ ...m, ats_score: report.score }));
    toast.success(`ATS Score: ${report.score}/100`);
  } catch (e: any) {
    console.error("Score error:", e);
    toast.error(e.message || "Failed to score resume");
  } finally {
    setBusy(null);
  }
}

  async function aiSummary() {
    if (!data.personal.summary && !meta.target_role) {
      return toast.error("Add what you do in the summary box first.");
    }
    setBusy("summary");
    try {
      const r = await callAI("rewrite_summary", {
        what_i_do: data.personal.summary || "experienced professional",
        target_role: meta.target_role,
        country: meta.country,
      });
      setData(d => ({ ...d, personal: { ...d.personal, summary: r.text } }));
      toast.success("Summary rewritten by AI");
    } catch (e: any) { toast.error(e.message); } finally { setBusy(null); }
  }

  async function aiBullets(idx: number) {
    const exp = data.experience[idx];
    if (!exp.bullets && !exp.role) return toast.error("Add the role and what you did first.");
    setBusy(`bul-${idx}`);
    try {
      const r = await callAI("rewrite_bullets", {
        raw: exp.bullets,
        role: exp.role,
        target_role: meta.target_role,
        country: meta.country,
      });
      setData(d => {
        const next = [...d.experience];
        next[idx] = { ...next[idx], bullets: r.text };
        return { ...d, experience: next };
      });
      toast.success("Bullets rewritten");
    } catch (e: any) { toast.error(e.message); } finally { setBusy(null); }
  }

  // Reuses the "rewrite_bullets" mode, so no change to your edge function is required
  async function aiProject(idx: number) {
    const p = data.projects[idx];
    if (!p.description && !p.name) return toast.error("Add the project name and a short description first.");
    setBusy(`proj-${idx}`);
    try {
      const r = await callAI("rewrite_bullets", {
        raw: p.description,
        role: `Project: ${p.name}`,
        target_role: meta.target_role,
        country: meta.country,
      });
      setData(d => {
        const next = [...d.projects];
        next[idx] = { ...next[idx], description: r.text };
        return { ...d, projects: next };
      });
      toast.success("Project description rewritten");
    } catch (e: any) { toast.error(e.message); } finally { setBusy(null); }
  }

  async function aiSkills() {
    setBusy("skills");
    try {
      const r = await callAI("suggest_skills", {
        target_role: meta.target_role,
        experience: data.experience.map(e => e.role).join(", "),
        country: meta.country,
      });
      setSkillsInput(r.text);
      toast.success("Skills suggested");
    } catch (e: any) { toast.error(e.message); } finally { setBusy(null); }
  }

 /* async function score() {
    if (!meta.target_role) return toast.error("Please set your target role first");

    setBusy("score");
    try {
      const resumeToScore = {
        ...data,
        skills: skillsInput.split(",").map(s => s.trim()).filter(Boolean),
      };
      const r = await callAI("score", {
        resume: resumeToScore,
        target_role: meta.target_role,
        country: meta.country,
      });

      setScoreReport(r);
      await supabase.from("resumes").update({ ats_score: r.score }).eq("id", id);
      setMeta(m => ({ ...m, ats_score: r.score }));
      toast.success(`ATS Score: ${r.score}/100`);
    } catch (e: any) {
      toast.error(e.message || "Failed to score resume");
    } finally {
      setBusy(null);
    }
  }
    */

  /* ---------- PDF ---------- */
  async function downloadPdf() {
    if (!previewRef.current) return;
    if (!meta.paid) {
      nav({ to: "/payment/$id", params: { id } });
      return;
    }

    setBusy("pdf");
    try {
      const canvas = await html2canvas(previewRef.current, { scale: 2, backgroundColor: "#ffffff" });
      const img = canvas.toDataURL("image/png");
      const pdf = new jsPDF({ unit: "px", format: "a4" });
      const pw = pdf.internal.pageSize.getWidth();
      const ph = (canvas.height * pw) / canvas.width;

      pdf.addImage(img, "PNG", 0, 0, pw, ph);
      pdf.save(`${meta.title || "resume"}.pdf`);
      toast.success("PDF downloaded");
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(null);
    }
  }

  /* ---------- List helpers ---------- */
  const addExp = () => setData(d => ({ ...d, experience: [...d.experience, { company: "", role: "", start: "", end: "", bullets: "" }] }));
  const rmExp = (i: number) => setData(d => ({ ...d, experience: d.experience.filter((_, j) => j !== i) }));
  const upExp = (i: number, k: string, v: string) => setData(d => {
    const n = [...d.experience];
    n[i] = { ...n[i], [k]: v };
    return { ...d, experience: n };
  });

  const addEdu = () => setData(d => ({ ...d, education: [...d.education, { school: "", degree: "", year: "" }] }));
  const rmEdu = (i: number) => setData(d => ({ ...d, education: d.education.filter((_, j) => j !== i) }));
  const upEdu = (i: number, k: string, v: string) => setData(d => {
    const n = [...d.education];
    n[i] = { ...n[i], [k]: v };
    return { ...d, education: n };
  });

  const addProject = () => setData(d => ({ ...d, projects: [...d.projects, { name: "", link: "", description: "" }] }));
  const rmProject = (i: number) => setData(d => ({ ...d, projects: d.projects.filter((_, j) => j !== i) }));
  const upProject = (i: number, k: keyof Project, v: string) => setData(d => {
    const n = [...d.projects];
    n[i] = { ...n[i], [k]: v };
    return { ...d, projects: n };
  });

  const addCert = () => setData(d => ({ ...d, certificates: [...d.certificates, { name: "", issuer: "", year: "", link: "" }] }));
  const rmCert = (i: number) => setData(d => ({ ...d, certificates: d.certificates.filter((_, j) => j !== i) }));
  const upCert = (i: number, k: keyof Certificate, v: string) => setData(d => {
    const n = [...d.certificates];
    n[i] = { ...n[i], [k]: v };
    return { ...d, certificates: n };
  });

  /* ---------- Preview data ---------- */
  const previewData: FullResume = {
    ...data,
    skills: skillsInput.split(",").map(s => s.trim()).filter(Boolean),
    projects: data.projects.map(p => ({ ...p, link: normalizeUrl(p.link) })),
    certificates: data.certificates.map(c => ({ ...c, link: normalizeUrl(c.link) })),
  };

  /* ---------- UI ---------- */
  return (
    <div className="min-h-screen">
      <Nav />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">

        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div className="flex-1 min-w-0">
            <Input
              value={meta.title}
              onChange={e => setMeta(m => ({ ...m, title: e.target.value }))}
              placeholder="Resume title"
              className="text-2xl font-serif h-auto py-2 bg-transparent border-0 border-b border-border rounded-none px-0 focus-visible:ring-0"
            />
            <p className="text-xs text-muted-foreground mt-1">
              {meta.country} · {meta.target_role || "Set target role below"}
              {meta.ats_score != null && ` · ATS ${meta.ats_score}/100`}
            </p>
          </div>

          <div className="flex gap-2 flex-wrap">
            <Button variant="outline" className="bg-transparent" onClick={save} disabled={!!busy}>
              <Save className="w-4 h-4 mr-1" /> {busy === "save" ? "Saving..." : "Save"}
            </Button>
            <Button
              variant="outline"
              className="bg-transparent"
              onClick={score}
              disabled={!!busy || !meta.target_role}
            >
              <Target className="w-4 h-4 mr-1" />
              {busy === "score" ? "Scoring..." : "Score"}
            </Button>
            <Button className="btn-hero border-0" onClick={downloadPdf} disabled={!!busy}>
              <Download className="w-4 h-4 mr-1" />
              {meta.paid ? "Download PDF" : "Pay & Download"}
            </Button>
          </div>
        </div>

        <div className="grid lg:grid-cols-2 gap-6">
          {/* ================= FORM COLUMN ================= */}
          <div className="space-y-6">

            {/* Target */}
            <div className="glass rounded-2xl p-5 space-y-4">
              <h2 className="font-serif text-xl">Target</h2>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <Label>Target role</Label>
                  <Input
                    value={meta.target_role}
                    onChange={e => setMeta(m => ({ ...m, target_role: e.target.value }))}
                    placeholder="e.g. Senior Frontend Developer"
                  />
                </div>
                <div>
                  <Label>Country</Label>
                  <Input
                    value={meta.country}
                    onChange={e => setMeta(m => ({ ...m, country: e.target.value }))}
                  />
                </div>
              </div>
            </div>

            {/* AI instruction */}
            <div className="glass rounded-2xl p-5 space-y-2">
              <div className="flex items-center gap-2">
                <Wand2 className="w-4 h-4" />
                <h2 className="font-serif text-xl">Tell the AI how to edit</h2>
              </div>
              <Input
                value={aiInstruction}
                onChange={e => setAiInstruction(e.target.value)}
                placeholder="Optional, e.g. keep it short, focus on React and APIs, use a confident tone"
              />
              <p className="text-xs text-muted-foreground">
                This is used by every "AI" button below. Leave it empty for the default rewrite.
              </p>
            </div>

            {/* Personal */}
            <div className="glass rounded-2xl p-5 space-y-4">
              <h2 className="font-serif text-xl">Personal details</h2>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <Label>Full name</Label>
                  <Input value={data.personal.name} onChange={e => setData(d => ({ ...d, personal: { ...d.personal, name: e.target.value } }))} />
                </div>
                <div>
                  <Label>Email</Label>
                  <Input type="email" value={data.personal.email} onChange={e => setData(d => ({ ...d, personal: { ...d.personal, email: e.target.value } }))} />
                </div>
                <div>
                  <Label>Phone</Label>
                  <Input value={data.personal.phone} onChange={e => setData(d => ({ ...d, personal: { ...d.personal, phone: e.target.value } }))} />
                </div>
                <div>
                  <Label>Location</Label>
                  <Input value={data.personal.location} onChange={e => setData(d => ({ ...d, personal: { ...d.personal, location: e.target.value } }))} />
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <Label>Summary</Label>
                  <Button type="button" size="sm" variant="outline" className="bg-transparent" onClick={aiSummary} disabled={!!busy}>
                    <Wand2 className="w-3.5 h-3.5 mr-1" />
                    {busy === "summary" ? "Writing..." : "Improve with AI"}
                  </Button>
                </div>
                <Textarea
                  rows={4}
                  value={data.personal.summary}
                  onChange={e => setData(d => ({ ...d, personal: { ...d.personal, summary: e.target.value } }))}
                  placeholder="Write a few lines about what you do, then click Improve with AI"
                />
              </div>
            </div>

            {/* Experience */}
            <div className="glass rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-serif text-xl">Experience</h2>
                <Button type="button" size="sm" variant="outline" className="bg-transparent" onClick={addExp}>
                  <Plus className="w-4 h-4 mr-1" />Add
                </Button>
              </div>
              {data.experience.map((x, i) => (
                <div key={i} className="rounded-xl border border-border p-4 space-y-3">
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div><Label>Company</Label><Input value={x.company} onChange={e => upExp(i, "company", e.target.value)} /></div>
                    <div><Label>Role</Label><Input value={x.role} onChange={e => upExp(i, "role", e.target.value)} /></div>
                    <div><Label>Start</Label><Input value={x.start} onChange={e => upExp(i, "start", e.target.value)} placeholder="Jan 2023" /></div>
                    <div><Label>End</Label><Input value={x.end} onChange={e => upExp(i, "end", e.target.value)} placeholder="Present" /></div>
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <Label>What you did</Label>
                      <Button type="button" size="sm" variant="outline" className="bg-transparent" onClick={() => aiBullets(i)} disabled={!!busy}>
                        <Sparkles className="w-3.5 h-3.5 mr-1" />
                        {busy === `bul-${i}` ? "Rewriting..." : "Rewrite with AI"}
                      </Button>
                    </div>
                    <Textarea rows={4} value={x.bullets} onChange={e => upExp(i, "bullets", e.target.value)} />
                  </div>
                  <Button type="button" size="sm" variant="ghost" onClick={() => rmExp(i)}>
                    <Trash2 className="w-4 h-4 mr-1" />Remove
                  </Button>
                </div>
              ))}
              {data.experience.length === 0 && (
                <p className="text-sm text-muted-foreground">No experience yet. Click Add.</p>
              )}
            </div>

            {/* Projects */}
            <div className="glass rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-serif text-xl">Projects</h2>
                <Button type="button" size="sm" variant="outline" className="bg-transparent" onClick={addProject}>
                  <Plus className="w-4 h-4 mr-1" />Add
                </Button>
              </div>
              {data.projects.map((p, i) => (
                <div key={i} className="rounded-xl border border-border p-4 space-y-3">
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <Label>Project name</Label>
                      <Input value={p.name} onChange={e => upProject(i, "name", e.target.value)} placeholder="Talent AI" />
                    </div>
                    <div>
                      <Label className="flex items-center gap-1"><Link2 className="w-3.5 h-3.5" />Project link</Label>
                      <Input
                        value={p.link}
                        onChange={e => upProject(i, "link", e.target.value)}
                        placeholder="github.com/you/project or your live site"
                      />
                      {!isValidUrl(p.link) && (
                        <p className="text-xs text-destructive mt-1">This doesn't look like a valid link.</p>
                      )}
                    </div>
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <Label>Description</Label>
                      <Button type="button" size="sm" variant="outline" className="bg-transparent" onClick={() => aiProject(i)} disabled={!!busy}>
                        <Sparkles className="w-3.5 h-3.5 mr-1" />
                        {busy === `proj-${i}` ? "Rewriting..." : "Rewrite with AI"}
                      </Button>
                    </div>
                    <Textarea
                      rows={3}
                      value={p.description}
                      onChange={e => upProject(i, "description", e.target.value)}
                      placeholder="What it does, the tech you used, and the result"
                    />
                  </div>
                  <Button type="button" size="sm" variant="ghost" onClick={() => rmProject(i)}>
                    <Trash2 className="w-4 h-4 mr-1" />Remove
                  </Button>
                </div>
              ))}
              {data.projects.length === 0 && (
                <p className="text-sm text-muted-foreground">No projects yet. Add a project and link to it.</p>
              )}
            </div>

            {/* Certificates */}
            <div className="glass rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-serif text-xl">Certificates</h2>
                <Button type="button" size="sm" variant="outline" className="bg-transparent" onClick={addCert}>
                  <Plus className="w-4 h-4 mr-1" />Add
                </Button>
              </div>
              {data.certificates.map((c, i) => (
                <div key={i} className="rounded-xl border border-border p-4 space-y-3">
                  <div className="grid sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <Label>Certificate name</Label>
                      <Input value={c.name} onChange={e => upCert(i, "name", e.target.value)} />
                    </div>
                    <div>
                      <Label>Year</Label>
                      <Input value={c.year} onChange={e => upCert(i, "year", e.target.value)} placeholder="2025" />
                    </div>
                    <div className="sm:col-span-1">
                      <Label>Issued by</Label>
                      <Input value={c.issuer} onChange={e => upCert(i, "issuer", e.target.value)} placeholder="Coursera, Google, Meta..." />
                    </div>
                    <div className="sm:col-span-2">
                      <Label className="flex items-center gap-1"><Link2 className="w-3.5 h-3.5" />Certificate link</Label>
                      <Input
                        value={c.link}
                        onChange={e => upCert(i, "link", e.target.value)}
                        placeholder="Link to the certificate or credential page"
                      />
                      {!isValidUrl(c.link) && (
                        <p className="text-xs text-destructive mt-1">This doesn't look like a valid link.</p>
                      )}
                    </div>
                  </div>
                  <Button type="button" size="sm" variant="ghost" onClick={() => rmCert(i)}>
                    <Trash2 className="w-4 h-4 mr-1" />Remove
                  </Button>
                </div>
              ))}
              {data.certificates.length === 0 && (
                <p className="text-sm text-muted-foreground">No certificates yet. Add one with a link to verify it.</p>
              )}
            </div>

            {/* Education */}
            <div className="glass rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-serif text-xl">Education</h2>
                <Button type="button" size="sm" variant="outline" className="bg-transparent" onClick={addEdu}>
                  <Plus className="w-4 h-4 mr-1" />Add
                </Button>
              </div>
              {data.education.map((x, i) => (
                <div key={i} className="rounded-xl border border-border p-4 space-y-3">
                  <div className="grid sm:grid-cols-3 gap-3">
                    <div><Label>School</Label><Input value={x.school} onChange={e => upEdu(i, "school", e.target.value)} /></div>
                    <div><Label>Degree</Label><Input value={x.degree} onChange={e => upEdu(i, "degree", e.target.value)} /></div>
                    <div><Label>Year</Label><Input value={x.year} onChange={e => upEdu(i, "year", e.target.value)} /></div>
                  </div>
                  <Button type="button" size="sm" variant="ghost" onClick={() => rmEdu(i)}>
                    <Trash2 className="w-4 h-4 mr-1" />Remove
                  </Button>
                </div>
              ))}
              {data.education.length === 0 && (
                <p className="text-sm text-muted-foreground">No education yet. Click Add.</p>
              )}
            </div>

            {/* Skills */}
            <div className="glass rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-serif text-xl">Skills</h2>
                <Button type="button" size="sm" variant="outline" className="bg-transparent" onClick={aiSkills} disabled={!!busy}>
                  <Sparkles className="w-3.5 h-3.5 mr-1" />
                  {busy === "skills" ? "Suggesting..." : "Suggest with AI"}
                </Button>
              </div>
              <Textarea
                rows={3}
                value={skillsInput}
                onChange={e => setSkillsInput(e.target.value)}
                placeholder="React, TypeScript, Tailwind CSS"
              />
              <p className="text-xs text-muted-foreground">Separate skills with commas.</p>
            </div>

            {/* ATS score report */}
            {scoreReport && (
              <div className="glass rounded-2xl p-5 border-[color:var(--gold)]/40">
                <div className="flex items-center gap-3 mb-3">
                  <div className="text-5xl font-serif text-[color:var(--gold)]">{scoreReport.score}</div>
                  <div>
                    <h3 className="font-serif text-xl">ATS Score</h3>
                    <p className="text-xs text-muted-foreground">
                      For {meta.target_role} in {meta.country}
                    </p>
                  </div>
                </div>
                <div className="grid sm:grid-cols-2 gap-4 mt-4 text-sm">
                  <div>
                    <h4 className="font-medium mb-2">Strengths</h4>
                    <ul className="space-y-1 text-muted-foreground">
                      {scoreReport.strengths.map((s, i) => <li key={i}>✓ {s}</li>)}
                    </ul>
                  </div>
                  <div>
                    <h4 className="font-medium mb-2">Improvements</h4>
                    <ul className="space-y-1 text-muted-foreground">
                      {scoreReport.improvements.map((s, i) => <li key={i}>→ {s}</li>)}
                    </ul>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* ================= PREVIEW COLUMN ================= */}
          <div className="lg:sticky lg:top-20 lg:self-start">
            <div className="text-xs text-muted-foreground mb-2">Live preview</div>
            <ResumePreview
              ref={previewRef}
              data={previewData}
              country={meta.country}
            />
          </div>
        </div>
      </div>
    </div>
  );
}