// Marginalia web-page relay: a tiny Cloudflare Worker.
//
// Browsers cannot read other websites directly, so Marginalia asks this relay to fetch a page
// and hand the HTML back. Setup is in README.md ("Reading web links").
//
// 1. Put the address of your Marginalia site in ALLOWED_ORIGINS (for GitHub Pages it looks like
//    "https://yourname.github.io", with no path and no trailing slash). Only those sites may use the relay.
//    Instead of editing this file you can set a Worker variable named ALLOWED_ORIGINS (comma separated).
// 2. Deploy. Paste the Worker's address into Marginalia on the start page, under "Web links".
// 3. For page illustrations, add a Workers AI binding named AI (Settings > Bindings > Add > Workers AI).
//    Without it web links still work; only the illustration button says it is not set up.
// 4. Optional, shared pictures: create a KV namespace and bind it to this Worker with the variable name PICS.
//    Pictures made by one student are then reused by classmates reading the same book, at no cost.
//    Optional variable TEACHER_KEY: whoever knows it can replace a shared picture, and can open the
//    teacher dashboard (see 8).
// 5. Optional, one shared Claude key: add a secret named ANTHROPIC_API_KEY (Settings > Variables and Secrets).
//    Readers then need no key of their own. Optional variable CLASS_CODE: if set, readers must type that word.
//    Optional variable ALLOWED_MODELS (comma separated) to change which models may be used.
// 6. Optional, Google voices: add a secret named GEMINI_API_KEY (a free key from Google AI Studio). The Fast voice list in Aa then offers them.
//    CLASS_CODE (see 5) protects this key too.
// 7. Optional, syncing across a student's own devices: create a D1 database, bind it to this Worker as DB
//    (Settings > Bindings > Add > D1 database), and run schema.sql against it once. Without it, the Aa panel's
//    "Sync across devices" switch says syncing is not set up. A student is identified by CLASS_CODE plus the
//    name they type, so CLASS_CODE should be set if this is turned on.
// 8. Optional, teacher dashboard: with syncing (7) set up, set the TEACHER_KEY secret (see 4) and open
//    teacher.html (next to index.html on your site). It asks for this relay's address and the teacher key,
//    then lists every student under CLASS_CODE with their progress, notes, characters, wordlist,
//    comprehension-check scores and reading-log reflections. Anyone who knows TEACHER_KEY can see all of
//    it -- it is one shared password, not separate teacher accounts -- so keep it to yourself and change it
//    (just edit the secret) if it ever leaks.

const ALLOWED_ORIGINS = ["https://jimboyoyo.github.io"];

// The picture models Marginalia can ask for. The key is what the reader's settings send.
// Each model takes slightly different input, so each has its own small recipe. Portrait sizes suit a book page.
const NEG = "text, letters, watermark, signature, blurry, deformed hands, extra fingers";
const MODELS = {
  "flux-schnell":   { id: "@cf/black-forest-labs/flux-1-schnell",  input: (p) => ({ prompt: p, steps: 6 }) },
  "flux2-klein-4b": { id: "@cf/black-forest-labs/flux-2-klein-4b", multipart: true, input: (p) => ({ prompt: p, width: "768", height: "1024" }) },
  "lucid-origin":   { id: "@cf/leonardo/lucid-origin",             input: (p) => ({ prompt: p, width: 768, height: 1024, num_steps: 25, guidance: 4.5 }) },
  "phoenix":        { id: "@cf/leonardo/phoenix-1.0",              input: (p) => ({ prompt: p, negative_prompt: NEG, width: 768, height: 1024, num_steps: 25, guidance: 2 }) },
  "sdxl-lightning": { id: "@cf/bytedance/stable-diffusion-xl-lightning", input: (p) => ({ prompt: p, negative_prompt: NEG, width: 768, height: 1024, num_steps: 4, guidance: 1 }) },
};
const DEFAULT_MODEL = "flux-schnell";
const MAX_PROMPT = 1500;
const PIC_TTL = 60 * 60 * 24 * 120;   // shared pictures are forgotten after 120 days (keeps the free 1 GB from filling up)
const PIC_MAX_B64 = 2200000;         // about 1.6 MB of picture
const CLAUDE_URL = "https://api.anthropic.com/v1/messages";
const DEFAULT_MODELS = ["claude-haiku-5-5", "claude-sonnet-5-5"];
const CLAUDE_MAX_TOKENS = 4500;      // a single answer can never be longer than this
const CLAUDE_MAX_CHARS = 40000;      // largest request (system prompt plus messages)
const MAX_BYTES = 4 * 1024 * 1024;   // largest page it will return
const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 15000;
const MAX_SYNC_BOOKS = 400;          // a student's whole library, generously; protects D1's free daily write quota
const MAX_STATE_CHARS = 1500000;     // one book's notes/marks/words/plates/etc as JSON text (chapters too, for an uploaded file)
const MAX_NAME_CHARS = 60;
const MAX_TEACHER_BOOKS = 2000;      // every student's every book, across a whole class; protects the Worker from one huge response
const UA = "Mozilla/5.0 (compatible; MarginaliaReader/1.0; +https://github.com)";

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const allowed = (env && env.ALLOWED_ORIGINS ? env.ALLOWED_ORIGINS.split(",").map((s) => s.trim()) : ALLOWED_ORIGINS);
    const originOk = !origin || allowed.includes("*") || allowed.includes(origin);
    // The error answer for a wrong origin also carries CORS headers, so the page can show a useful message.
    const cors = {
      "Access-Control-Allow-Origin": origin || "*",
      "Access-Control-Expose-Headers": "X-Final-URL, X-Image-Model",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, X-Teacher-Key, X-Class-Code, X-Student-Name",
      "Vary": "Origin",
    };
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (!originOk) return json(403, "This relay does not allow requests from " + origin + ". Add that address to ALLOWED_ORIGINS in the Worker.", cors);
    const path = new URL(request.url).pathname;
    if (path === "/image") return image(request, env, cors);
    if (path === "/speech") return speech(request, env, cors, origin, allowed);
    if (path === "/pic") return pics(request, env, cors);
    if (path === "/claude") return claude(request, env, cors, origin, allowed);
    if (path === "/sync") return sync(request, env, cors, origin, allowed);
    if (path === "/teacher") return teacher(request, env, cors);
    if (request.method !== "GET") return json(405, "Only GET is supported.", cors);

    const target = new URL(request.url).searchParams.get("url");
    if (!target) return json(200, null, cors, { ok: true, service: "marginalia-relay" });

    let url = target;
    const bad0 = checkUrl(url);
    if (bad0) return json(400, bad0, cors);

    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    try {
      let res;
      for (let i = 0; ; i++) {
        res = await fetch(url, {
          redirect: "manual",
          signal: ctl.signal,
          headers: { "User-Agent": UA, "Accept": "text/html,application/xhtml+xml,text/plain;q=0.8,*/*;q=0.5", "Accept-Language": "en,sv;q=0.8" },
        });
        const loc = res.headers.get("location");
        if (res.status >= 300 && res.status < 400 && loc) {
          if (i >= MAX_REDIRECTS) return json(502, "The link redirects too many times.", cors);
          url = new URL(loc, url).href;
          const bad = checkUrl(url);
          if (bad) return json(400, bad, cors);
          continue;
        }
        break;
      }
      if (!res.ok) return json(502, "That site answered with an error (" + res.status + "). It may block automatic readers or need a login.", cors);
      const ct = res.headers.get("content-type") || "";
      if (!/text\/html|application\/xhtml|text\/plain|text\/markdown/i.test(ct)) {
        return json(415, "That link is not a web page (it is " + (ct.split(";")[0] || "an unknown type") + "). PDFs and downloads are not supported.", cors);
      }
      const chunks = [];
      let size = 0;
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > MAX_BYTES) { try { await reader.cancel(); } catch (e) {} return json(413, "That page is too large.", cors); }
        chunks.push(value);
      }
      const bytes = new Uint8Array(size);
      let off = 0;
      for (const c of chunks) { bytes.set(c, off); off += c.length; }
      return new Response(decode(bytes, ct), {
        status: 200,
        headers: { ...cors, "Content-Type": "text/html; charset=utf-8", "X-Final-URL": url, "Cache-Control": "public, max-age=300" },
      });
    } catch (e) {
      return json(502, e && e.name === "AbortError" ? "That site took too long to answer." : "Could not reach that site.", cors);
    } finally {
      clearTimeout(timer);
    }
  },
};

// POST /image  {"prompt": "...", "model": "flux-schnell"}  ->  a picture made by Workers AI
async function image(request, env, cors) {
  if (request.method !== "POST") return json(405, "Send a POST request with a prompt.", cors);
  if (!env || !env.AI) return json(501, "Illustrations are not set up in the relay yet. Add a Workers AI binding named AI to the Worker.", cors);
  let body;
  try { body = await request.json(); } catch (e) { return json(400, "The request was not valid JSON.", cors); }
  const prompt = String((body && body.prompt) || "").trim().slice(0, MAX_PROMPT);
  if (prompt.length < 5) return json(400, "The prompt is empty.", cors);
  const key = body && MODELS[body.model] ? body.model : DEFAULT_MODEL;
  const m = MODELS[key];
  try {
    let args = m.input(prompt);
    if (m.multipart) {   // FLUX.2 models want a multipart form
      const form = new FormData();
      for (const [k, v] of Object.entries(args)) form.append(k, String(v));
      const r = new Response(form);
      args = { multipart: { body: r.body, contentType: r.headers.get("content-type") } };
    }
    const out = await env.AI.run(m.id, args);
    const bytes = await toBytes(out);
    if (!bytes || bytes.length < 100) return json(502, "The image service returned nothing. Try again.", cors);
    return new Response(bytes, { status: 200, headers: { ...cors, "Content-Type": sniff(bytes), "X-Image-Model": key, "Cache-Control": "no-store" } });
  } catch (e) {
    const msg = String((e && e.message) || e);
    if (/limit|quota|neurons|capacity|exceeded/i.test(msg)) return json(429, "The free image allowance for today is used up. Try again tomorrow, or choose a lighter model in the settings.", cors);
    if (/nsfw|flagged|safety/i.test(msg)) return json(422, "The image service refused that scene. Try another page.", cors);
    return json(502, "The image service failed with " + key + ": " + msg.slice(0, 160), cors);
  }
}

// ---- Spoken voice: POST /speech {text, model: "melo"|"aura", voice} -> mp3.   GET /speech -> whether Workers AI is attached.
// "melo" is the Standard voice's model name in the reader's request, kept for compatibility; Cloudflare retired MeloTTS itself on
// 2026-11-20 (see developers.cloudflare.com/changelog/post/2026-11-05-planned-model-deprecations), so it is actually served by
// Aura-2 now. Aura-2 is English and Spanish only (no French), and it costs about the same as the four named narrators (Aura-1) -
// MeloTTS's much larger free-tier allowance is gone.
const MAX_SPEECH = 1200;
const STD_LANGS = ["en", "es"];   // languages the Standard voice can read; anything else falls back to the reader's browser voice
const AURA_VOICES = ["asteria", "luna", "stella", "athena", "hera", "orion", "arcas", "perseus", "angus", "orpheus", "helios", "zeus"];
async function speech(request, env, cors, origin, allowed) {
  if (request.method === "GET") return json(200, null, cors, { ok: true, enabled: !!(env && env.AI), aura: AURA_VOICES, gemini: !!(env && env.GEMINI_API_KEY), needsCode: !!(env && env.CLASS_CODE) });
  if (request.method !== "POST") return json(405, "Send a POST request with text.", cors);
  if (env && env.GEMINI_API_KEY) {                      // Google voices: peek at the body to see whether this request is for one
    let b0 = null;
    try { b0 = await request.clone().json(); } catch (e) { /* the normal path reports bad JSON */ }
    if (b0 && b0.model === "gemini") return geminiSpeech(request, env, cors, origin, allowed, b0);
  }
  if (!env || !env.AI) return json(501, "The spoken voice is not set up in the relay yet. Add a Workers AI binding named AI to the Worker.", cors);
  let body;
  try { body = await request.json(); } catch (e) { return json(400, "The request was not valid JSON.", cors); }
  const text = String((body && body.text) || "").trim().slice(0, MAX_SPEECH);
  if (!/[\p{L}\p{N}]/u.test(text)) return json(400, "There is no text to read.", cors);
  const aura = body && body.model === "aura";
  const lang = body && STD_LANGS.includes(body.lang) ? body.lang : "en";
  const voice = aura && AURA_VOICES.includes(body.voice) ? body.voice : "asteria";
  try {
    const out = aura
      ? await env.AI.run("@cf/deepgram/aura-1", { text, speaker: voice, encoding: "mp3" })
      : await env.AI.run(lang === "es" ? "@cf/deepgram/aura-2-es" : "@cf/deepgram/aura-2-en", { text, speaker: lang === "es" ? "aquila" : "luna", encoding: "mp3" });
    const bytes = await audioBytes(out);
    if (!bytes || bytes.length < 200) return json(502, "The voice service returned no audio. Try again.", cors);
    return new Response(bytes, { status: 200, headers: { ...cors, "Content-Type": "audio/mpeg", "X-Voice-Model": aura ? "aura" : "melo", "Cache-Control": "no-store" } });
  } catch (e) {
    const msg = String((e && e.message) || e);
    if (/limit|quota|neurons|capacity|exceeded/i.test(msg)) return json(429, "The free voice allowance for today is used up. Try again tomorrow.", cors);
    return json(502, "The voice service failed: " + msg.slice(0, 160), cors);
  }
}
// ---- Google Gemini voices (optional): add a secret GEMINI_API_KEY (a free key from Google AI Studio).
// Readers pick a voice such as "gemini:Kore" in the Aa panel. Spending a key needs a browser from ALLOWED_ORIGINS and, if CLASS_CODE is set, the class code.
// Optional variables: GEMINI_TTS_MODEL (default gemini-3.8-flash-tts; gemini-3.8-flash-lite-tts is the cheaper one),
// GEMINI_TTS_STYLE (a default delivery direction such as "calm, clear audiobook narration"; the reader can send its own style for each book).
const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/";
const GEMINI_VOICES = ["Zephyr", "Puck", "Charon", "Kore", "Fenrir", "Leda", "Orus", "Aoede", "Callirrhoe", "Autonoe", "Enceladus", "Iapetus", "Umbriel", "Algieba", "Despina", "Erinome", "Algenib", "Rasalgethi", "Laomedeia", "Achernar", "Alnilam", "Schedar", "Gacrux", "Pulcherrima", "Achird", "Zubenelgenubi", "Vindemiatrix", "Sadachbia", "Sadaltager", "Sulafat"];
async function geminiSpeech(request, env, cors, origin, allowed, body) {
  const needsCode = !!env.CLASS_CODE;
  if (!origin || (!allowed.includes(origin) && !allowed.includes("*"))) return json(403, "This relay only answers readers from its own site.", cors);
  if (allowed.includes("*") && !needsCode) return json(403, "Set ALLOWED_ORIGINS to your site address, or set a CLASS_CODE, before sharing a Google key.", cors);
  if (needsCode && request.headers.get("X-Class-Code") !== env.CLASS_CODE) return json(401, "The class code is missing or wrong.", cors);
  const text = String(body.text || "").trim().slice(0, MAX_SPEECH);
  if (!/[\p{L}\p{N}]/u.test(text)) return json(400, "There is no text to read.", cors);
  const voice = GEMINI_VOICES.includes(body.voice) ? body.voice : "Kore";
  const model = env.GEMINI_TTS_MODEL || "gemini-3.8-flash-tts", style = String((typeof body.style === "string" && body.style.trim()) || env.GEMINI_TTS_STYLE || "").trim().slice(0, 300);   // the reader sends a per-book style; the variable is the fallback
  const headers = { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY };
  const block = { type: "text", text };
  if (style) block.annotations = [{ type: "speech_metadata", style }];
  let res;
  try {
    res = await fetch(GEMINI_URL + "interactions", { method: "POST", headers, body: JSON.stringify({ model, input: [{ type: "user_input", content: [block] }], response_format: { type: "audio" }, generation_config: { speech_config: [{ voice }] } }) });
    if (res.status === 404 || res.status === 400) {      // the older generateContent form of the same call
      const part = { text }; if (style) part.speech_metadata = { style };
      const r2 = await fetch(GEMINI_URL + "models/" + model + ":generateContent", { method: "POST", headers, body: JSON.stringify({ contents: [{ role: "user", parts: [part] }], generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { voice } } } }) });
      if (r2.ok) res = r2;
    }
  } catch (e) { return json(502, "Could not reach Google.", cors); }
  let j = null;
  try { j = await res.json(); } catch (e) { /* not JSON */ }
  if (!res.ok) {
    const m = String((j && j.error && (j.error.message || j.error)) || ("HTTP " + res.status)).slice(0, 200);
    if (res.status === 429) return json(429, "Google's free voice allowance is used up for now (" + m + "). Wait a little, or choose another voice.", cors);
    if (res.status === 401 || res.status === 403) return json(502, "Google did not accept the key: " + m, cors);
    return json(502, "Google voice failed: " + m, cors);
  }
  const a = geminiAudio(j);
  if (!a) return json(502, "Google returned no audio. Try again.", cors);
  let bytes = b64ToBytes(a.data);
  if (!(bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46)) bytes = wavFromPcm(bytes, parseInt((/rate=(\d+)/.exec(a.mime || "") || [])[1], 10) || 24000);   // raw PCM: give it a header
  if (bytes.length < 200) return json(502, "Google returned no audio. Try again.", cors);
  return new Response(bytes, { status: 200, headers: { ...cors, "Content-Type": "audio/wav", "X-Voice-Model": "gemini", "Cache-Control": "no-store" } });
}
function geminiAudio(j) {
  let found = null;
  (function walk(o) {
    if (!o || typeof o !== "object") return;
    if (Array.isArray(o)) { o.forEach(walk); return; }
    if (o.inlineData && typeof o.inlineData.data === "string") found = { data: o.inlineData.data, mime: o.inlineData.mimeType };
    else if (o.type === "audio" && typeof o.data === "string") found = { data: o.data, mime: o.mime_type };
    for (const k of Object.keys(o)) if (o[k] && typeof o[k] === "object") walk(o[k]);
  })(j);
  return found;
}
function b64ToBytes(s) { const bin = atob(s), b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); return b; }
function wavFromPcm(pcm, rate) {            // 16-bit mono little-endian
  const out = new Uint8Array(44 + pcm.length), v = new DataView(out.buffer), str = (o, t) => { for (let i = 0; i < t.length; i++) out[o + i] = t.charCodeAt(i); };
  str(0, "RIFF"); v.setUint32(4, 36 + pcm.length, true); str(8, "WAVE"); str(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, pcm.length, true); out.set(pcm, 44);
  return out;
}
async function audioBytes(out) {
  if (typeof out === "string") out = { audio: out };
  if (out && typeof out === "object" && typeof out.audio === "string") {
    const bin = atob(out.audio), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  if (out instanceof Uint8Array) return out;
  if (out instanceof ArrayBuffer) return new Uint8Array(out);
  if (out && typeof out.getReader === "function") return new Uint8Array(await new Response(out).arrayBuffer());
  return null;
}

// GET /claude -> whether this relay holds a Claude key.   POST /claude -> the same body the Messages API takes, answered with the key kept here.
async function claude(request, env, cors, origin, allowed) {
  const has = !!(env && env.ANTHROPIC_API_KEY);
  const needsCode = !!(env && env.CLASS_CODE);
  if (request.method === "GET") return json(200, null, cors, { ok: true, enabled: has, needsCode });
  if (request.method !== "POST") return json(405, "GET or POST only.", cors);
  if (!has) return json(501, "This relay has no Claude key. Add a secret named ANTHROPIC_API_KEY to the Worker.", cors);
  // Spending someone's key needs a browser from an allowed address, and a class code when one is set.
  if (!origin || (!allowed.includes(origin) && !allowed.includes("*"))) return json(403, "This relay only answers readers from its own site.", cors);
  if (allowed.includes("*") && !needsCode) return json(403, "Set ALLOWED_ORIGINS to your site address, or set a CLASS_CODE, before sharing a Claude key.", cors);
  if (needsCode && request.headers.get("X-Class-Code") !== env.CLASS_CODE) return json(401, "The class code is missing or wrong.", cors);
  let b;
  try { b = await request.json(); } catch (e) { return json(400, "The request was not valid JSON.", cors); }
  const models = env.ALLOWED_MODELS ? env.ALLOWED_MODELS.split(",").map((x) => x.trim()) : DEFAULT_MODELS;
  if (!b || !models.includes(b.model)) return json(400, "That model is not allowed here. Allowed: " + models.join(", ") + ".", cors);
  if (!Array.isArray(b.messages) || !b.messages.length) return json(400, "No messages.", cors);
  const size = JSON.stringify(b.messages).length + String(b.system || "").length;
  if (size > CLAUDE_MAX_CHARS) return json(413, "That request is too large.", cors);
  // only these fields are passed on: no tools, no extras
  const out = { model: b.model, max_tokens: Math.min(Math.max(parseInt(b.max_tokens, 10) || 400, 1), CLAUDE_MAX_TOKENS), messages: b.messages, stream: !!b.stream };
  if (b.system) out.system = String(b.system);
  if (b.thinking && b.thinking.type === "disabled") out.thinking = { type: "disabled" };
  let res;
  try {
    res = await fetch(CLAUDE_URL, { method: "POST", headers: { "content-type": "application/json", "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" }, body: JSON.stringify(out) });
  } catch (e) { return json(502, "Could not reach Claude.", cors); }
  return new Response(res.body, { status: res.status, headers: { ...cors, "Content-Type": res.headers.get("content-type") || "application/json", "Cache-Control": "no-store" } });
}

// GET /pic?key=...  -> a stored picture, or 404.   POST /pic -> store one (the first picture for a spot wins).
async function pics(request, env, cors) {
  if (!env || !env.PICS) return json(501, "Shared pictures are not set up in the relay.", cors);
  const KEY = /^v1:[0-9a-f]{8,64}:\d{1,4}:\d{1,6}$/;
  if (request.method === "GET") {
    const key = new URL(request.url).searchParams.get("key") || "";
    if (!KEY.test(key)) return json(400, "Bad key.", cors);
    const v = await env.PICS.get(key);
    if (!v) return json(404, "none", cors);
    return new Response(v, { status: 200, headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
  }
  if (request.method !== "POST") return json(405, "GET or POST only.", cors);
  let b;
  try { b = await request.json(); } catch (e) { return json(400, "The request was not valid JSON.", cors); }
  if (!b || !KEY.test(String(b.key || ""))) return json(400, "Bad key.", cors);
  const image = String(b.image || "");
  if (image.length < 200 || image.length > PIC_MAX_B64 || /[^A-Za-z0-9+/=]/.test(image)) return json(400, "Bad picture.", cors);
  let head;
  try { head = atob(image.slice(0, 16)); } catch (e) { return json(400, "Bad picture.", cors); }
  const type = head.charCodeAt(0) === 0x89 && head[1] === "P" ? "image/png" : head.charCodeAt(0) === 0xff && head.charCodeAt(1) === 0xd8 ? "image/jpeg" : head.slice(0, 4) === "RIFF" && head.slice(8, 12) === "WEBP" ? "image/webp" : "";
  if (!type) return json(400, "That is not a picture.", cors);
  const teacher = !!(env.TEACHER_KEY && request.headers.get("X-Teacher-Key") === env.TEACHER_KEY);
  if (!teacher && (await env.PICS.get(b.key))) return json(200, null, cors, { ok: true, stored: false });
  const rec = {
    cap: String(b.cap || "").slice(0, 200), prompt: String(b.prompt || "").slice(0, 1500), model: String(b.model || "").slice(0, 40),
    style: String(b.style || "").slice(0, 200), t: Date.now(), type, image,
  };
  await env.PICS.put(b.key, JSON.stringify(rec), { expirationTtl: PIC_TTL });
  return json(200, null, cors, { ok: true, stored: true });
}

// POST /sync  -- a student's own state (notes, bookmarks, word list, quiz stats, reading position, illustration
// metadata, and for an uploaded file its chapters too), kept so it follows them from one device to another.
// Identified by CLASS_CODE (if set) plus X-Student-Name; a book is identified by its "key" (the same fingerprint
// the reader already uses: a Gutenberg id, a web link, or a title+author+length for an uploaded file), so the
// same book on two devices lands on the same row. Each book's state is kept as one JSON blob and replaced whole,
// whichever device last touched it wins (by its updated_at) -- simple, and enough for one student on their own
// devices, which is the only case this needs to resolve.
async function sync(request, env, cors) {
  const needsCode = !!(env && env.CLASS_CODE);
  if (request.method === "GET") return json(200, null, cors, { ok: true, enabled: !!(env && env.DB), needsCode });
  if (!env || !env.DB) return json(501, "Syncing is not set up in the relay yet. Add a D1 database binding named DB to the Worker, and run schema.sql once (see README.md).", cors);
  if (needsCode && request.headers.get("X-Class-Code") !== env.CLASS_CODE) return json(401, "The class code is missing or wrong.", cors);
  const nameDisplay = String(request.headers.get("X-Student-Name") || "").trim().slice(0, MAX_NAME_CHARS);
  if (!nameDisplay) return json(400, "A name is needed to sync.", cors);
  const nameKey = nameDisplay.toLowerCase().replace(/\s+/g, " ");
  const classCode = needsCode ? env.CLASS_CODE : "-";
  if (request.method !== "POST") return json(405, "Send a POST request.", cors);
  let body;
  try { body = await request.json(); } catch (e) { return json(400, "The request was not valid JSON.", cors); }
  const since = Number(body && body.since) || 0;
  const books = Array.isArray(body && body.books) ? body.books : [];
  if (books.length > MAX_SYNC_BOOKS) return json(413, "That is too many books to sync at once.", cors);
  const now = Date.now();
  try {
    const seen = await env.DB.prepare("SELECT 1 FROM students WHERE class_code = ?1 AND name_key = ?2").bind(classCode, nameKey).first();
    if (seen) await env.DB.prepare("UPDATE students SET name_display = ?3, last_seen = ?4 WHERE class_code = ?1 AND name_key = ?2").bind(classCode, nameKey, nameDisplay, now).run();
    else await env.DB.prepare("INSERT INTO students (class_code, name_key, name_display, created_at, last_seen) VALUES (?1, ?2, ?3, ?4, ?4)").bind(classCode, nameKey, nameDisplay, now).run();

    const stmts = [], skipped = [];
    for (const b of books) {
      const key = String((b && b.key) || "").slice(0, 300);
      if (!key) continue;
      const stateText = JSON.stringify((b && b.state) || {});
      if (stateText.length > MAX_STATE_CHARS) { skipped.push({ key, title: String((b && b.title) || key).slice(0, 60), reason: "too large to sync (" + Math.round(stateText.length / 1000) + " KB)" }); continue; }
      const updatedAt = Number(b.updated_at) || now;
      stmts.push(env.DB.prepare(
        "INSERT INTO books (class_code, name_key, book_key, title, author, state_json, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) " +
        "ON CONFLICT (class_code, name_key, book_key) DO UPDATE SET title = excluded.title, author = excluded.author, state_json = excluded.state_json, updated_at = excluded.updated_at " +
        "WHERE excluded.updated_at >= books.updated_at"
      ).bind(classCode, nameKey, key, String((b && b.title) || "").slice(0, 300), String((b && b.author) || "").slice(0, 300), stateText, updatedAt));
    }
    if (stmts.length) await env.DB.batch(stmts);

    const rows = await env.DB.prepare("SELECT book_key, title, author, state_json, updated_at FROM books WHERE class_code = ?1 AND name_key = ?2 AND updated_at > ?3 ORDER BY updated_at ASC")
      .bind(classCode, nameKey, since).all();
    const out = (rows.results || []).map((r) => {
      let state = {};
      try { state = JSON.parse(r.state_json); } catch (e) {}
      return { key: r.book_key, title: r.title, author: r.author, state, updated_at: r.updated_at };
    });
    return json(200, null, cors, { ok: true, now, books: out, skipped });
  } catch (e) {
    return json(502, "Syncing failed: " + String((e && e.message) || e).slice(0, 200), cors);
  }
}

// GET /teacher  -- everything synced for every student under CLASS_CODE, for the teacher dashboard (teacher.html).
// Needs TEACHER_KEY set as a secret, and the request to carry the same value in X-Teacher-Key; this is the only
// check (one shared password, not per-teacher accounts -- see the setup note at the top of this file). Each
// book's state is pared down before it's sent: the heavy, dashboard-irrelevant fields (chapter text, illustration
// style notes, the illustrations themselves) are dropped so a class's worth of books stays a reasonably small
// response, but everything a teacher would actually want to read (notes, characters, wordlist, comprehension
// history, reading-log reflections, and the word counts needed to compute reading progress) is kept whole.
const TEACHER_STATE_FIELDS = ["pos", "notes", "marks", "words", "wstats", "comp", "nbEntries", "nbNotes", "nbLogs", "wc", "total", "added"];
async function teacher(request, env, cors) {
  if (request.method !== "GET") return json(405, "GET only.", cors);
  if (!env || !env.TEACHER_KEY) return json(501, "The teacher dashboard is not set up: add a secret named TEACHER_KEY to the Worker.", cors);
  if (!env.DB) return json(501, "Syncing is not set up in the relay yet, so there is nothing to show: add a D1 database binding named DB (see README.md).", cors);
  if (request.headers.get("X-Teacher-Key") !== env.TEACHER_KEY) return json(401, "Wrong teacher key.", cors);
  const classCode = env.CLASS_CODE || "-";
  try {
    const students = (await env.DB.prepare("SELECT name_key, name_display, created_at, last_seen FROM students WHERE class_code = ?1 ORDER BY name_display COLLATE NOCASE ASC").bind(classCode).all()).results || [];
    const rows = (await env.DB.prepare("SELECT name_key, book_key, title, author, state_json, updated_at FROM books WHERE class_code = ?1 ORDER BY updated_at DESC LIMIT ?2").bind(classCode, MAX_TEACHER_BOOKS).all()).results || [];
    const byStudent = new Map();
    for (const r of rows) {
      let full = {};
      try { full = JSON.parse(r.state_json); } catch (e) {}
      const state = {};
      for (const f of TEACHER_STATE_FIELDS) if (full[f] !== undefined) state[f] = full[f];
      const book = { key: r.book_key, title: r.title, author: r.author, updated_at: r.updated_at, state };
      if (!byStudent.has(r.name_key)) byStudent.set(r.name_key, []);
      byStudent.get(r.name_key).push(book);
    }
    const out = students.map((s) => ({
      name: s.name_display, created_at: s.created_at, last_seen: s.last_seen,
      books: byStudent.get(s.name_key) || [],
    }));
    return json(200, null, cors, { ok: true, now: Date.now(), students: out });
  } catch (e) {
    return json(502, "Could not load the class: " + String((e && e.message) || e).slice(0, 200), cors);
  }
}

// Models answer in different ways: base64 text in an object, or the picture bytes as a stream.
async function toBytes(out) {
  if (out && typeof out === "object" && typeof out.image === "string") {
    const bin = atob(out.image), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  if (out && out.image && typeof out.image !== "string") return toBytes(out.image);
  if (out instanceof Uint8Array) return out;
  if (out instanceof ArrayBuffer) return new Uint8Array(out);
  if (out && typeof out.getReader === "function") return new Uint8Array(await new Response(out).arrayBuffer());
  return null;
}
function sniff(b) {
  if (b[0] === 0x89 && b[1] === 0x50) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57) return "image/webp";
  return "image/jpeg";
}

function json(status, error, cors, extra) {
  return new Response(JSON.stringify(extra || { error }), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8" } });
}

// Only public web addresses are allowed, so the relay cannot be used to reach private networks.
function checkUrl(u) {
  let x;
  try { x = new URL(u); } catch (e) { return "That is not a valid link."; }
  if (!/^https?:$/.test(x.protocol)) return "Only http and https links work.";
  if (x.username || x.password) return "Links with a user name or password are not allowed.";
  if (x.port && x.port !== "80" && x.port !== "443") return "That port is not allowed.";
  const h = x.hostname.toLowerCase();
  if (h.startsWith("[") || h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal") || !h.includes(".")) return "That address is not allowed.";
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) {
    const [a, b] = h.split(".").map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)) return "That address is not allowed.";
  }
  return null;
}

// Pages are not always UTF-8; turn them into UTF-8 text so the browser can read them.
function decode(bytes, ct) {
  let label = (/charset=["']?([\w-]+)/i.exec(ct) || [])[1];
  if (!label) {
    const head = new TextDecoder("latin1").decode(bytes.subarray(0, 2048));
    label = (/<meta[^>]+charset=["']?([\w-]+)/i.exec(head) || [])[1];
  }
  try { return new TextDecoder(label || "utf-8").decode(bytes); }
  catch (e) { return new TextDecoder("utf-8").decode(bytes); }
}
