// Santa Image Maker — Vercel serverless backend (fal.ai).
// The fal API key lives ONLY in the FAL_KEY environment variable
// (Vercel Project Settings > Environment Variables). Never put it in code,
// in the repo, or in chat.
//
// Quality model: fal-ai/nano-banana/edit (Gemini 2.5 Flash Image via fal),
// $0.0398 per image at time of writing — a $10 balance covers ~251 images.
// Rate limit: 3 successful generations per IP per rolling 24 hours.
// NOTE: the counter is in-memory per warm serverless instance (best effort);
// it resets on cold starts and is not shared across instances. It is a
// cost guard, not a hard guarantee.
const hits = new Map(); // ip -> [timestamps of successful/reserved generations]
const LIMIT = 3, WINDOW_MS = 24 * 60 * 60 * 1000;
const MODEL = process.env.FAL_MODEL || "fal-ai/nano-banana/edit";
const POLL_MS = 2000, MAX_WAIT_MS = 50000; // stay under Vercel maxDuration 60

const PROMPTS = {
  classic: "simple cute flat storybook art, clean outlines, flat matte colors, almost no shading",
  cool: "simple cute flat storybook art, clean outlines, flat matte colors, almost no shading, wearing ONE pair of black sunglasses with one lens over EACH eye and the bridge in the middle of the face — never squeeze both lenses onto one eye",
  cute: "extra cute chibi art, big sparkling eyes, rosy blush cheeks, flat matte colors, clean outlines, almost no shading",
};

function prompt(style, glasses) {
  const eyewear = style === "cool"
    ? "Sunglasses are required, spanning both eyes."
    : glasses
      ? "Add one pair of round Santa glasses, one round lens over each eye. No sunglasses."
      : "Do NOT add sunglasses or glasses. Keep any existing eyepatch exactly as it is.";
  return [
    "Edit the uploaded image into cute Santa art. Style: " + (PROMPTS[style] || PROMPTS.classic) + ".",
    "Keep the same character/person, face, pose, outfit/clothing, colors and background exactly the same — do not change the clothes, do not add a Santa coat.",
    "Only add: a simple red Santa hat with white fur trim and pom-pom on the head, and a short fluffy white Santa beard and mustache on the face that does not cover the eyes.",
    eyewear,
    "FULL-FRAME 1:1 square image, edge to edge: keep the exact same crop and composition as the uploaded square image, the subject stays the same large size and fills the frame, and the background extends all the way to every edge and corner of the canvas.",
    "Do NOT shrink the subject, do NOT place it on a white canvas, and do NOT add any white border, frame, margin, padding or letterbox bars around the image. This is not a sticker and has no white outline.",
    "No text, no watermark, no extra characters, no glossy/photorealistic AI look.",
  ].join(" ");
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function falFetch(url, key, opts = {}, timeoutMs = 15000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...opts,
      signal: ctrl.signal,
      headers: { Authorization: `Key ${key}`, "Content-Type": "application/json", ...(opts.headers || {}) },
    });
  } finally { clearTimeout(t); }
}

function detailOf(data) {
  const d = data && (data.detail || data.error || data.message);
  return typeof d === "string" ? d : JSON.stringify(d || "").slice(0, 300);
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const key = process.env.FAL_KEY;
  if (!key) return res.status(500).json({ error: "Server is not configured yet (missing FAL_KEY)." });

  let body = req.body || {};
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
  const { image, mimeType, glasses } = body;
  const style = PROMPTS[body.style] ? body.style : "classic";
  if (!image || typeof image !== "string" || image.length > 5_500_000 || !/^[A-Za-z0-9+/=\s]+$/.test(image))
    return res.status(400).json({ error: "Please upload an image up to 10 MB." });
  if (!/^image\/(png|jpeg|webp)$/.test(mimeType || ""))
    return res.status(400).json({ error: "Only JPG, PNG or WEBP images work." });

  // Reserve a slot before calling fal so parallel requests can't burst past
  // the limit; refund the slot if generation fails.
  const ip = String(req.headers["x-forwarded-for"] || req.headers["x-real-ip"] || "unknown").split(",")[0].trim() || "unknown";
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= LIMIT)
    return res.status(429).json({ error: "You have used your 3 free Santa images for today. Please come back tomorrow 🎅" });
  const stamp = now;
  recent.push(stamp); hits.set(ip, recent);
  const refund = () => {
    const arr = (hits.get(ip) || []).filter((t) => t !== stamp);
    if (arr.length) hits.set(ip, arr); else hits.delete(ip);
  };
  // Occasional cleanup so the map can't grow forever on a warm instance.
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < WINDOW_MS)) hits.delete(k);

  try {
    const submit = await falFetch(`https://queue.fal.run/${MODEL}`, key, {
      method: "POST",
      body: JSON.stringify({
        prompt: prompt(style, !!glasses),
        image_urls: [`data:${mimeType};base64,${image.replace(/\s/g, "")}`],
        num_images: 1,
        aspect_ratio: "1:1",
        output_format: "png",
        sync_mode: true,
        limit_generations: true,
      }),
    });
    const submitted = await submit.json().catch(() => ({}));
    if (!submit.ok) {
      refund();
      console.error("fal submit error", submit.status, detailOf(submitted));
      if (submit.status === 402 || submit.status === 429)
        return res.status(429).json({ error: "AI credits are used up right now. Please try again later." });
      if (submit.status === 401 || submit.status === 403)
        return res.status(500).json({ error: "Server is not configured correctly. Please try again later." });
      return res.status(502).json({ error: "Something went wrong. Please try again." });
    }

    // Some endpoints answer synchronously; otherwise poll the queue.
    let result = submitted.images ? submitted : null;
    const statusUrl = submitted.status_url, responseUrl = submitted.response_url;
    if (!result) {
      if (!statusUrl || !responseUrl) { refund(); return res.status(502).json({ error: "Something went wrong. Please try again." }); }
      const deadline = Date.now() + MAX_WAIT_MS;
      let status = "";
      while (Date.now() < deadline) {
        await sleep(POLL_MS);
        const s = await falFetch(statusUrl, key).catch(() => null);
        if (!s) continue; // transient network error: keep polling
        const sd = await s.json().catch(() => ({}));
        status = sd.status || "";
        if (status === "COMPLETED") break;
        if (status === "FAILED" || status === "CANCELLED" || status === "ERROR") break;
      }
      if (status !== "COMPLETED") {
        refund();
        console.error("fal generation not completed, status:", status || "timeout");
        return res.status(504).json({ error: "That took too long. Please try again." });
      }
      const r = await falFetch(responseUrl, key);
      result = await r.json().catch(() => ({}));
      if (!r.ok) { refund(); console.error("fal result error", r.status, detailOf(result)); return res.status(502).json({ error: "Something went wrong. Please try again." }); }
    }

    const out = result.images && result.images[0];
    if (!out || !out.url) { refund(); return res.status(502).json({ error: "Something went wrong. Please try again." }); }

    // sync_mode returns a data URI; otherwise download the CDN image and
    // hand the browser base64 (same contract as before, no CORS issues).
    const dataUri = /^data:([^;,]+);base64,(.+)$/.exec(out.url);
    if (dataUri) return res.status(200).json({ image: dataUri[2], mimeType: dataUri[1] });
    const imgRes = await fetch(out.url);
    if (!imgRes.ok) { refund(); return res.status(502).json({ error: "Something went wrong. Please try again." }); }
    const buf = Buffer.from(await imgRes.arrayBuffer());
    if (!buf.length || buf.length > 15_000_000) { refund(); return res.status(502).json({ error: "Something went wrong. Please try again." }); }
    return res.status(200).json({
      image: buf.toString("base64"),
      mimeType: out.content_type || imgRes.headers.get("content-type") || "image/png",
    });
  } catch (e) {
    refund();
    console.error("generate failed", e && e.message);
    return res.status(502).json({ error: "Something went wrong. Please try again." });
  }
};
