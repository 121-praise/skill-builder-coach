const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

// llama-3.3-70b-versatile was shut down by Groq, so we use gpt-oss-120b instead.
// You can change the model later without editing code by setting a GROQ_MODEL secret.
const MODEL = Deno.env.get("GROQ_MODEL") || "openai/gpt-oss-120b";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });

  try {
    const { mode, payload } = await req.json();

    const GROQ_API_KEY = Deno.env.get("GROQ_API_KEY")?.trim();
    if (!GROQ_API_KEY) throw new Error("Missing GROQ_API_KEY");

    if (!mode || !payload) throw new Error("Mode and payload are required");

    // Optional instruction typed by the user in the "Tell the AI how to edit" box
    const extra = payload.instruction
      ? `\n\nAdditional instruction from the user: ${payload.instruction}`
      : "";

    let systemPrompt = "";
    let userPrompt = "";

    switch (mode) {
      case "rewrite_summary":
        systemPrompt =
          "You are an expert resume writer. Rewrite the professional summary to be powerful, concise, and impactful. Return only the rewritten summary, with no introduction or quotation marks.";
        userPrompt = `Rewrite this summary for a ${payload.target_role} role in ${payload.country || "Nigeria"}:\n\n${payload.what_i_do}${extra}`;
        break;

      case "rewrite_bullets":
        systemPrompt =
          "You are an expert resume bullet point writer. Turn responsibilities into strong achievement statements using action verbs. Return only the bullet points, one per line, with no introduction.";
        userPrompt = `Role: ${payload.role}\nTarget: ${payload.target_role}\nCountry: ${payload.country || "Nigeria"}\n\nOriginal text:\n${payload.raw}${extra}`;
        break;

      case "suggest_skills":
        systemPrompt = "You are a skills optimization expert for resumes.";
        userPrompt = `Suggest 12-18 relevant skills for a ${payload.target_role} role. Return only comma-separated skills.${extra}`;
        break;

      case "score":
        // The model must answer with JSON so the page can show the score, strengths and improvements
        systemPrompt =
          "You are an ATS (applicant tracking system) expert. Score the resume from 0 to 100 for the target role and country. " +
          'Reply with ONLY a JSON object in this exact shape: {"score": number, "strengths": string[], "improvements": string[]}. ' +
          "Give 3 to 5 short items in each list. The score must be an integer from 0 to 100.";
        userPrompt = `Target role: ${payload.target_role}\nCountry: ${payload.country || "Nigeria"}\n\nResume JSON:\n${JSON.stringify(payload.resume, null, 2)}`;
        break;

      default:
        throw new Error(`Unknown mode: ${mode}`);
    }

    const requestBody: Record<string, unknown> = {
      model: MODEL,
      temperature: mode === "score" ? 0.2 : 0.7,
      // Reasoning models use part of this budget for thinking, so it must be generous
      max_tokens: mode === "score" ? 2500 : 3000,
      reasoning_effort: "low",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    };

    // Makes Groq return clean JSON for scoring
    if (mode === "score") {
      requestBody.response_format = { type: "json_object" };
    }

    const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${GROQ_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(requestBody),
    });

    const data = await r.json().catch(() => null);

    if (!r.ok) {
      console.error("Groq error:", r.status, JSON.stringify(data));
      throw new Error(data?.error?.message || `Groq request failed (${r.status})`);
    }

    const text = data?.choices?.[0]?.message?.content?.trim();
    if (!text) {
      console.error("Empty Groq response:", JSON.stringify(data));
      throw new Error("Groq returned an empty response");
    }

    // Score mode: parse the JSON and return { score, strengths, improvements }
    if (mode === "score") {
      let parsed: any;
      try {
        parsed = JSON.parse(text.replace(/```json|```/g, "").trim());
      } catch {
        console.error("Could not parse score JSON:", text);
        throw new Error("The AI returned an invalid score format. Please try again.");
      }

      const score = Math.max(0, Math.min(100, Math.round(Number(parsed?.score))));
      if (!Number.isFinite(score)) {
        throw new Error("The AI did not return a valid score. Please try again.");
      }

      return json({
        score,
        strengths: Array.isArray(parsed?.strengths) ? parsed.strengths : [],
        improvements: Array.isArray(parsed?.improvements) ? parsed.improvements : [],
      });
    }

    // All other modes keep returning { text }
    return json({ text });
  } catch (e: any) {
    console.error(e);
    return json({ error: e.message || "Internal error" }, 500);
  }
});