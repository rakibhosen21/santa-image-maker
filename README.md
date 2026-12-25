# Santa Image Maker 🎅

Upload your image and become Santa — cute Santa art, hat & beard only.
Made for Christmas 🎄 · Made by TOBI

## Deploy (GitHub + Vercel)
1. Push this folder to a GitHub repo.
2. Import the repo in Vercel (framework preset: Other, no build command).
3. In Vercel > Project > Settings > Environment Variables add:
   - `GEMINI_API_KEY` — your Google AI Studio key (paste it only in Vercel, never in code/chat)
   - `GEMINI_MODEL` — optional, defaults to `gemini-2.5-flash-image`
4. Deploy. The backend is `api/generate.js` (serverless), frontend is `public/`.

## Important: Gemini quota / cost
- The Gemini API **free tier currently has 0 image-generation quota** (verified
  2026-12-25: `429 ... generate_content_free_tier_requests, limit: 0`).
  A free key alone will NOT generate images.
- Enable billing on the Google AI Studio / Google Cloud project (paid tier)
  for image generation to work.
- Rough cost at ~$0.039/image: 1,000 images ≈ $39, **2,000 images ≈ $78**
  plus small input-token costs. Daily paid-tier limits depend on your tier —
  check https://aistudio.google.com/rate-limit for your project.
- The API route rate-limits each IP to 12 images/hour to protect quota/cost.

## Privacy
Uploaded images are sent to Google Gemini to create the Santa art and are not
stored by this site.
