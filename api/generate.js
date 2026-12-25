// Santa Image Maker — Vercel serverless backend.
// The Gemini API key lives ONLY in the GEMINI_API_KEY environment variable
// (Vercel Project Settings > Environment Variables). Never put it in code,
// in the repo, or in chat.
const hits = new Map(); // best-effort per-IP rate limit (per warm instance)
const LIMIT = 12, WINDOW_MS = 60 * 60 * 1000;

const PROMPTS = {
  classic: "simple cute flat sticker/storybook art, clean outlines, flat matte colors, almost no shading",
  cool: "simple cute flat sticker/storybook art, clean outlines, flat matte colors, almost no shading, wearing ONE pair of black sunglasses with one lens over EACH eye and the bridge in the middle of the face — never squeeze both lenses onto one eye",
  cute: "extra cute chibi sticker art, big sparkling eyes, rosy blush cheeks, flat matte colors, clean outlines, almost no shading",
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
    "Square 1:1 profile-style framing, subject centered. No text, no watermark, no extra characters, no glossy/photorealistic AI look.",
  ].join(" ");
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(500).json({ error: "Server is not configured yet (missing GEMINI_API_KEY)." });

  const ip = (req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= LIMIT) return res.status(429).json({ error: "Too many images from this device. Please wait a bit and try again." });
  recent.push(now); hits.set(ip, recent);

  const { image, mimeType, style, glasses } = req.body || {};
  if (!image || typeof image !== "string" || image.length > 5_500_000)
    return res.status(400).json({ error: "Please upload an image up to 10 MB." });
  if (!/^image\/(png|jpeg|webp)$/.test(mimeType || ""))
    return res.status(400).json({ error: "Only JPG, PNG or WEBP images work." });

  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash-image";
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ parts: [
          { text: prompt(style, !!glasses) },
          { inlineData: { mimeType, data: image } },
        ] }],
        generationConfig: { responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio: "1:1" } },
      }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = data?.error?.message || "";
      if (r.status === 429)
        return res.status(429).json({ error: "AI image quota is used up right now. The site owner needs Gemini billing/quota enabled — please try again later." });
      console.error("Gemini error", r.status, msg.slice(0, 300));
      return res.status(502).json({ error: "Something went wrong. Please try again." });
    }
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const img = parts.find((p) => p.inlineData?.data);
    if (!img) return res.status(502).json({ error: "Something went wrong. Please try again." });
    return res.status(200).json({ image: img.inlineData.data, mimeType: img.inlineData.mimeType || "image/png" });
  } catch (e) {
    console.error("generate failed", e.message);
    return res.status(502).json({ error: "Something went wrong. Please try again." });
  }
};
