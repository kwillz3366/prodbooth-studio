# ProdBooth Promotion & Buyer Acquisition Kit
**Live URL:** `https://prod-booth.onrender.com/`  
**Pricing Built Into App:** Free Tier (`$0`) · Pro Pass (`$9.99/mo` or `$79.99/yr`) · Lifetime FX Chains  
**Built-In Promo Codes (`src/components/ProCheckoutModal.tsx`):**
- `PRODBOOTH50` — **50% off** (early-buyer launch offer: `$4.99/mo` or `$39.99/yr`)
- `FOUNDER100` — **100% comp** (give to music YouTubers/TikTokers in exchange for a demo video)

---

## Step 0 — Activate Real Payments Before Sending Buyers (5 Minutes)
Your `/api/health` check currently reports `"stripeLiveConfigured": false`, which means checkout runs in demo mode. Before you send paid traffic or launch posts:

1. In your **Stripe Dashboard**, create two recurring Prices (`$9.99/month` and `$79.99/year`) and copy their `price_...` IDs.
2. In your **Render Dashboard → Environment Variables**, add:
   - `STRIPE_SECRET_KEY=sk_live_...`
   - `STRIPE_PRICE_PRO_MONTHLY=price_...`
   - `STRIPE_PRICE_PRO_ANNUAL=price_...`
   - `PUBLIC_APP_URL=https://prod-booth.onrender.com`
3. Verify at `https://prod-booth.onrender.com/api/health` that `"stripeLiveConfigured": true`.
4. Note on Render Free Tier: Render's free instance sleeps after 15 minutes of inactivity (first load takes ~30s). Once buyers start paying, upgrade Render to **Starter ($7/mo)** or set an uptime monitor / custom domain (e.g., `prodbooth.studio`) so cold starts never lose a buyer.

---

## Core Buyer Positioning (Who Buys & Why)
| Target Buyer | Their Pain Point | Your Winning Hook |
|---|---|---|
| **Bedroom Vocalists & Rappers** | Need Auto-Tune + beat + mic recording without buying a $300 MacBook setup or $29.99/mo Antares | *"Record centered studio vocals with built-in Auto-Tune Pro & harmonies right in Chrome — $0 to start."* |
| **Beatmakers & Sample Producers** | BandLab feels basic; FL Studio / Serato Sample cost $100–$499 | *"496 royalty-free loops, 16-pad MPC sample chopper, 6-stem AI splitter & 320 kbps MP3 export in one tab."* |
| **Podcasters / Content Creators** | Need quick vocal cleanup, stem isolation, and WAV export on any Chromebook/laptop | *"Zero install, zero plugin headaches — open the link and export studio WAVs in 60 seconds."* |

---

## 1. TikTok / Instagram Reels / YouTube Shorts Scripts (Highest ROI)
Music producers buy visually after *hearing* an instant before/after in the first 2 seconds. Record your screen on `https://prod-booth.onrender.com/` with your phone or OBS.

### Script A — "Browser DAW vs $500 Setup" (25 sec)
- **0–3s (Hook on screen):** *"Stop paying $300+ just to record a song on your laptop."*
- **3–10s (Show Sequencer + Sample Chopper):** *"This runs 100% in your browser — 496 built-in loops, a 16-pad MPC sample chopper, and an AI 6-stem splitter."*
- **10–19s (Show Mic Booth + Auto-Tune Pro):** *"Plug in any mic, turn on Auto-Tune Pro, add +3rd/+5th vocal harmonies in one click, and export 320 kbps MP3 or WAV."*
- **19–25s (CTA):** *"Free to start right now at `prod-booth.onrender.com` — use code `PRODBOOTH50` for 50% off Pro."*

### Script B — "Steal Any Sample in 10 Seconds" (20 sec)
- **0–3s (Hook):** *"Watch me flip a full song into a beat inside one browser tab."*
- **3–12s:** Drop audio into **AI Tools → 6-Stem Splitter**, isolate drums/melody, send straight to the **16-Pad MPC Chopper**, tap out chops.
- **12–20s:** *"No downloads, works on Windows, Mac, and Chromebook. Link in bio (`prod-booth.onrender.com`)."*

### Script C — "How to Fix Left-Ear-Only Mic Recording + Auto-Tune Free" (25 sec)
- **0–4s (Hook):** *"Why does your USB mic only play in one ear? Here's the instant fix."*
- **4–16s:** Open ProdBooth Vocal Booth, arm track, show centered stereo monitoring + live Auto-Tune Pro + key lock.
- **16–25s:** *"Built straight into ProdBooth — try it free at `prod-booth.onrender.com`."*

---

## 2. X (Twitter) Launch Thread (Copy & Paste)
Attach `public/og-cover.png` to Post 1 and a 20-second screen recording to Post 2.

**Post 1:**
> I built **ProdBooth** — a full zero-install music studio that runs straight in your browser.
>
> • 16-pad MPC sample chopper  
> • Vocal booth w/ built-in Auto-Tune Pro & harmonies  
> • 6-stem AI splitter  
> • 496 royalty-free loops + USB MIDI learn  
> • 320 kbps MP3 & WAV export  
>
> Try it free (no download): https://prod-booth.onrender.com/

**Post 2:**
> Most browser DAWs feel like toys, and desktop DAWs cost $200–$600 before you even buy Auto-Tune or a sample chopper.
>
> ProdBooth gives bedroom artists & beatmakers a dark, console-grade studio on any laptop — even a Chromebook.

**Post 3:**
> Recorded a demo? Switch straight from the **Beat Sequencer** to the **Vocal Booth** (with centered-mono USB mic routing + key-locked pitch correction), mix on **Buses & Aux Sends**, and export mastered WAV/MP3.

**Post 4:**
> Free to create and export.  
> If you want 128 tracks, unlimited AI stems, and pro vocal FX chains, **Pro Pass** is $9.99/mo ($79.99/yr).
>
> First 100 early buyers get **50% off** with code **`PRODBOOTH50`** at checkout:  
> https://prod-booth.onrender.com/

---

## 3. Reddit Launch Posts (Value-First, Subreddit-Safe)

### For `r/makinghiphop` & `r/WeAreTheMusicMakers` (Feedback + Free Tool)
**Title:** *I built a free browser DAW with a 16-pad MPC chopper, 6-stem AI splitter, and built-in vocal Auto-Tune (no install needed)*  
**Body:**
> Hey producers & vocalists — I've been building **ProdBooth** (`https://prod-booth.onrender.com/`), a browser-based DAW aimed at artists who want to chop samples, make beats, and track vocals without installing heavy software or paying $30/mo for separate vocal plugins.
>
> **What's live right now (free to try, no download):**
> - **16-Pad MPC Sample Chopper** with transient slicing & pitch/time-stretch handles
> - **6-Stem AI Splitter** & Audio-to-MIDI extraction
> - **Vocal Booth** with centered-mono USB mic monitoring, YIN + TD-PSOLA pitch correction, and one-click `+3rd / +5th` harmonies
> - **496 built-in loops**, Piano Roll, Bus/Aux routing, USB MIDI CC Learn, and WAV / 320 kbps MP3 export
>
> Would love honest feedback from people who record vocals or flip samples — especially on latency, the mixer layout, and what workflow features you'd want next. (And if anyone wants to test the Pro tier, **`PRODBOOTH50`** takes 50% off.)

### For `r/SideProject` & `r/IndieHackers` (Maker / Launch Story)
**Title:** *Launched ProdBooth: a browser DAW + AI stem splitter + vocal booth built with React, Web Audio API & Node ($9.99/mo)*  
**Body:**
> Just pushed **ProdBooth** live at `https://prod-booth.onrender.com/`.
>
> Goal: give self-produced artists a real DAW + vocal pitch-correction workflow in one browser tab instead of juggling FL Studio + Antares + third-party stem splitters.
>
> **Stack:** React 19, TypeScript, Tailwind v4, custom Web Audio API engine (lookahead scheduler, TD-PSOLA pitch correction, STFT-HPSS stem separation, offline WAV + 320 kbps MP3 rendering), and Node HTTP/WebSocket backend.
>
> Free tier is open to everyone; Pro Pass is $9.99/mo (`PRODBOOTH50` for 50% off). Curious what you think of the onboarding and conversion flow!

---

## 4. Product Hunt Launch Kit
- **Name:** ProdBooth
- **Tagline (60 chars max):** `Pro browser DAW with AI stems, MPC chopper & Auto-Tune` (54 chars)
- **Topics:** `Music`, `Audio`, `Artificial Intelligence`, `Web App`, `Productivity`
- **Thumbnail / Gallery Image:** Upload `/home/user/public/og-cover.png` + 3 clean screenshots of the Studio Timeline, MPC Sample Chopper, and Mixer.
- **First Maker Comment:**
  > Hey Product Hunt! 👋 I built **ProdBooth** because making a full track in 2026 still forces independent artists to buy a $200+ desktop DAW, a $30/mo vocal pitch plugin, and separate AI stem splitters.
  >
  > ProdBooth puts a dark console-grade DAW in one URL (`https://prod-booth.onrender.com/`):
  > - **496 loops + Step Sequencer + Piano Roll**
  > - **16-Pad MPC Sample Chopper + Time-Stretch**
  > - **Vocal Booth with built-in Auto-Tune Pro & centered-mono USB mic support**
  > - **6-Stem AI Splitter + Bus/Aux Mixer + 320 kbps MP3/WAV export**
  >
  > Product Hunt community gets **50% off Pro Pass** with code **`PRODBOOTH50`**. Jump straight into the studio and let me know what you create!

---

## 5. Creator Seeding & Affiliate Outreach (Fastest Way to First 50 Paid Users)
Send this DM to 20–30 micro-creators (2k–50k followers) who post *"free beatmaking websites"*, *"how to record vocals at home"*, or *"BandLab tutorials"* on TikTok, YouTube Shorts, and Instagram:

> *"Hey [Name] — huge fan of your home-recording/beat videos. I just launched **ProdBooth** (`https://prod-booth.onrender.com/`), a browser DAW with a 16-pad MPC chopper, 6-stem AI splitter, and built-in Auto-Tune Pro vocal booth (no install). Want a free lifetime Pro comp code (`FOUNDER100`) to test it out for a video? Zero pressure — if you like it, I can also set up a custom 50%-off code for your followers."*

---

## 6. Waitlist-to-Buyer Email Funnel
Export your waitlist anytime from the **Home → Export Waitlist CSV** button or `/api/waitlist`:

- **Email 1 (Day 0 — Welcome + Quick Win):**  
  *Subject:* Your ProdBooth studio is unlocked (+ 50% off code)  
  *Body:* Link straight to `https://prod-booth.onrender.com/`, 3-step quick start (Pick loop → Record vocal → Export MP3), and `PRODBOOTH50` code.
- **Email 2 (Day 2 — Feature Spotlight):**  
  *Subject:* How to chop any sample & split 6 stems in your browser  
  *Body:* Highlight MPC Chopper + 6-Stem Splitter + Auto-Tune Pro vs paying $30/mo elsewhere.
- **Email 3 (Day 5 — Urgency Offer):**  
  *Subject:* Last chance for 50% off ProdBooth Pro (`$4.99/mo`)  
  *Body:* Remind them `PRODBOOTH50` drops Pro Pass to `$4.99/mo` or `$39.99/yr`.

---

## 7. 7-Day Launch Execution Plan
- **Day 1:** Set Stripe live keys on Render (`/api/health` → `stripeLiveConfigured: true`) + deploy the new SEO/OpenGraph build (`prodbooth-release.zip`).
- **Day 2:** Post X launch thread + upload 2 short-form videos (Script A & B) to TikTok, IG Reels, and YouTube Shorts.
- **Day 3:** Send 15 Creator Seeding DMs (`FOUNDER100`) to BandLab/FL Studio tutorial creators.
- **Day 4:** Post value-first threads on `r/makinghiphop`, `r/WeAreTheMusicMakers`, and `r/SideProject`.
- **Day 5:** Launch on **Product Hunt** (12:01 AM PT) and share the PH link across Discord producer servers & X.
- **Day 6–7:** Reply to every comment, export waitlist emails, send Email 1–2, and double down on whichever TikTok/Short angle got the highest clicks.
