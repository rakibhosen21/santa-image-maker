# Santa Image Maker 🎅

Upload your image and become Santa — cute Santa art, hat & beard only.
Made for Christmas 🎄 · Made by TOBI

Live: https://santa-image-maker.vercel.app

## Deploy (GitHub + Vercel)
1. Push this folder to a GitHub repo.
2. Import the repo in Vercel (framework preset: Other, no build command).
3. In Vercel > Project > Settings > Environment Variables add:
   - `FAL_KEY` — your fal.ai API key (create it at fal.ai/dashboard/keys;
     paste it only in Vercel, never in code/chat)
   - `FAL_MODEL` — optional, defaults to `fal-ai/nano-banana/edit`
4. Deploy / redeploy. The backend is `api/generate.js` (serverless),
   frontend is `public/`. Remove the old `GEMINI_API_KEY` variable if present.

## Model, cost, limits
- Quality model: **fal-ai/nano-banana/edit** (Gemini 2.5 Flash Image via
  fal.ai) — same quality class as the original Gemini version.
- Price verified 2026-12-25 on fal's model page: **$0.0398 per image**.
  A **$10 balance ≈ 251 images** (before any failed-request refunds).
- Rate limit: **3 successful generations per IP per rolling 24 hours**
  (failed generations are refunded and don't count). The counter is
  in-memory per warm serverless instance, so it is a best-effort cost
  guard, not a hard guarantee across cold starts/instances.
- No auto top-up: when the fal balance runs out, generation returns a
  friendly "credits used up" message instead of charging more.

## Privacy
Uploaded images are sent to fal.ai to create the Santa art and are not
stored by this site. Results use fal `sync_mode`, so they are not kept in
fal request history.
