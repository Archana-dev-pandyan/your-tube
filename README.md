# YourTube: Internship Extension (ElevanceSkills)

A full-stack YouTube-style video platform built during training, extended with six internship features.

- **Live site:** https://your-tube-iota.vercel.app/
- **Repository:** https://github.com/Archana-dev-pandyan/your-tube
- **Author:** Archana Shankar Pandyan

## Tech stack
| Layer | Technology |
|-------|------------|
| Frontend | Next.js (pages router), TypeScript, Tailwind CSS, shadcn/ui |
| Backend | Node.js, Express, MongoDB (Mongoose) |
| Authentication | Firebase Authentication (Google sign-in), verified on the server |
| Payments | Razorpay (test mode) |
| Real-time calls | WebRTC (media) + Socket.IO (signaling) |
| Email | Brevo transactional email API |
| Video storage | Cloudinary |
| Hosting | Vercel (frontend), Render (backend) |

## Features by task

### Task 1: Multilingual commenting and moderation
- Translate button on comments and replies into Hindi, Marathi, French, Spanish, German or English; translations are cached, with server and browser fallbacks
- Username, profile picture, location, exact date and time, "edited" status
- Like, dislike, reply, @mentions, sorting (newest, oldest, most liked, most relevant)
- Edit and delete within 30 minutes, with edit history kept
- Profanity, duplicate, repeated-character, emoji-spam and malicious-link detection; rate limiting then reCAPTCHA
- Report with a reason (spam, harassment, offensive, other); reported comments are flagged for admin review and never auto-deleted
- Admin moderation page (hide, dismiss, restore) with report logs and notes
- Handles duplicate reports, deleted parents with replies, translation failures and simultaneous edits

### Task 2: Download management
- Daily limits by plan (Free 1, Bronze 3, Silver 7, Gold unlimited), reset at midnight IST
- Checks the active subscription, remaining quota and file availability before every download
- Downloads page (also a tab on the user's channel) with title, thumbnail, date and time, status, size, plan used and remaining quota
- Audit record: user, video, time, IP, browser, OS, device type and plan
- Same video the same day is counted once; atomic quota prevents simultaneous-device abuse; interrupted downloads refund the quota; up to 3 registered devices

### Task 3: Subscription management
- Free, Bronze, Silver, Gold with monthly, quarterly and yearly pricing and a comparison view
- Dashboard: status, days left, next renewal, billing history, features
- Upgrade, downgrade, renew, cancel through Razorpay test payments, with server-side signature verification
- Handles failed, cancelled and duplicate payments, and recovers payments completed during a network interruption
- Stores payment ID, order ID, invoice number, amount, currency, status, dates and renewal flag
- Invoice email after purchase; expired plans fall back to Free with data kept
- Enforced benefits: download limits, premium-only videos, Free daily watch-time limit

### Task 4: Login-time theme and security
- Light theme for logins between 5:00 and 12:00 IST, dark otherwise; saved to the profile and changeable at any time
- Login record: IP, browser and version, OS, device type and model, time, city, state, country, coordinates
- OTP by email for a new browser, device, IP or city; trusted devices for a configurable period
- Account security page: login history (including failed OTPs), trusted devices, sign out of all devices

### Task 5: Custom video player
- Custom controls: play, volume slider, mute, speeds 0.5x to 2x, 10-second seeks, theater, full screen, Picture-in-Picture, subtitles
- Time, duration, remaining time, buffer progress, loading indicator, quality label, autoplay countdown with cancel
- Resume from the last position, periodic progress saving, completion at 90%, one video playing at a time
- Keyboard shortcuts, timeline hover preview, auto-hiding controls

### Task 6: Video calling
- One-to-one and group calls (up to 6) via meeting link or room code
- Mic, camera, front/rear camera switch, screen share, raise hand, participants list, chat with emoji and files
- Names, speaking indicator, mic and camera status, connection quality, call duration
- Host controls: mute (with allow-unmute), remove, lock, co-hosts, chat and screen-share permissions
- Reconnection, refresh recovery, permission-denied handling, noise suppression, low-bandwidth adaptation, local recording (host)

## Try it
1. Open the live site and sign in with any Google account.
2. Payments use Razorpay **test mode**: card `4111 1111 1111 1111`, any future expiry, any CVV, OTP `1234`.
3. A new account's first sign-in becomes its trusted device; signing in later from a new browser or network asks for an email OTP.
4. Calls need two accounts: create a call at `/call`, copy the link, open it in another browser or on a phone.
5. The moderation page (`/admin/reports`) is only for accounts with the admin role (see the screenshots in the report).

## Run locally
```bash
# backend
cd server
cp .env.example .env     # fill in the values
npm install
npm start

# frontend (another terminal)
cd yourtube
cp .env.example .env.local
npm install
npm run dev
```

## Known limitations
- Plan benefits such as 4K quality, faster streaming, ad-free viewing and exclusive courses are shown as features; the enforced ones are downloads, premium videos and watch time
- Renewal is manual (no automatic recurring charge)
- OTP is sent by email only
- Call media is end-to-end encrypted by WebRTC between browsers; chat messages are not end-to-end encrypted
- Call recording is saved locally on the host's computer
- Translation uses free public services and can be rate-limited
- The backend runs on a free Render plan and can take about a minute to wake up
