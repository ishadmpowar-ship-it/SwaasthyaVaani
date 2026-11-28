# SwasthyaVaani (ASHA Voice) – Speak Once. Structure Every Record.

An AI-powered, multilingual, voice-first documentation assistant built for India's ASHA and ANM frontline health workers. SwasthyaVaani turns natural spoken home-visit narrations into structured beneficiary records, deterministic clinical safety alerts, drug-kit inventory updates, and supervisor review workflows.

## The Problem
ASHA workers routinely collect health information across multiple beneficiaries during a single household visit (for example, an expectant mother and her children) and across multiple registers (ANC, HBNC newborn care, immunization, general home visits, and vital birth/death events). Manually recording every detail separately is repetitive, slow, and prone to transcription errors.

## Our Solution
**One Voice Recording → One Household Visit → Multiple Beneficiary Records**

Workers speak naturally in **Hindi, Marathi, Tamil, Telugu, Malayalam, Punjabi, Gujarati, or English** (including natural code-switching). SwasthyaVaani transcribes speech verbatim, separates individual family members on one confirmation screen, checks deterministic clinical safety thresholds, updates ASHA drug-kit stock, and organizes records for ANM/PHC supervisor review.

## Main Features
- **One Household Visit, Multiple Beneficiary Records:** Record one narration (or run the built-in House 125 sample demo) to extract and edit separate records for pregnant women, children, and infants linked to the same household visit ID.
- **5 Dedicated Home-Visit Flows:** Pregnancy / ANC Follow-up, Newborn & Child Care (HBNC), Vaccination Follow-up, General Home Visit, and Birth & Death Vital Events.
- **8 Indian Languages + English UI:** Full interface and voice support across English, Hindi, Marathi, Tamil, Telugu, Malayalam, Punjabi, and Gujarati.
- **Deterministic Clinical Safety Rules:** Configurable rule-based alerts (low Hb, high BP, maternal danger signs, low infant weight, missed vaccinations, vital death review) — AI assists extraction only and never diagnoses or prescribes.
- **ASHA Drug-Kit Stock Tracker:** Automatic and manual tracking of IFA, Calcium, ORS, Zinc, Paracetamol, and Nischay kits with low-stock indicators.
- **Supervisor Dashboard & Role-Based Views:** Filterable review queue, follow-up tracking, and configurable clinical alert thresholds.
- **Zero-API-Key Local Demo Mode:** Runs out of the box without any `.env` file or API keys via **Continue in Local Demo Mode**, while optionally supporting Google Sign-In, Firebase Firestore, and Google Gemini AI voice features when configured.

## Technology Stack
- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons
- **Backend Server:** Node.js 22, Express 4 (`server.ts`)
- **AI (Optional):** Google Gemini API (`@google/genai`) for multilingual speech-to-text, structured clinical extraction, multi-beneficiary separation, and TTS
- **Auth & Database (Optional Cloud Sync):** Firebase Authentication (Google Sign-In) & Cloud Firestore with hardened security rules (`firestore.rules`)
- **Containerization:** Multi-stage Docker (`Dockerfile` + `docker-compose.yml`)

## Prerequisites
- **For Docker:** Docker Engine & Docker Compose v2
- **For Local Development:** Node.js 22+ and npm

## Running with Docker (One Command)
No `.env` file or API keys are required to build and launch the application:

```bash
docker compose up --build
```

Once started, open:
- **Application Homepage:** `http://localhost:3000`
- **Health Check:** `http://localhost:3000/api/health`

To enable optional cloud AI voice features inside Docker, export `GEMINI_API_KEY` in your shell or create a local `.env` file from `.env.example` before running `docker compose up --build`.

## Running Locally (Without Docker)
1. Install dependencies:
   ```bash
   npm install
   ```
2. *(Optional)* Copy `.env.example` to `.env` and add `GEMINI_API_KEY` if you want cloud AI voice transcription and extraction:
   ```bash
   cp .env.example .env
   ```
3. Start in development mode:
   ```bash
   npm run dev
   ```
   Or build and run the production server:
   ```bash
   npm run build
   NODE_ENV=production npm start
   ```
4. Open `http://localhost:3000`. Click **Continue in Local Demo Mode (No API Key Required)** to explore the full application immediately without external credentials, or sign in with Google if Firebase is configured for your domain.

## Port Information
- The server binds to `0.0.0.0` on port **`3000`** (configurable via `PORT`).
- Docker Compose maps **`3000:3000`**.

## Environment Variables
See `.env.example` for all supported variables. **None are mandatory to start the app:**

| Variable | Required | Default | Description |
| :--- | :---: | :---: | :--- |
| `PORT` | No | `3000` | Port Express listens on (`0.0.0.0`) |
| `NODE_ENV` | No | `production` (Docker) | Set to `production` to serve built `dist/` assets |
| `GEMINI_API_KEY` | No | *(empty)* | Optional Google Gemini API key for AI voice transcription, extraction, and TTS. When unset, AI actions display a friendly configuration notice while all other features continue working. |
| `APP_URL` | No | `http://localhost:3000` | Public URL where the app is deployed |

## GitHub Setup & Deployment
1. Never commit `.env` files, service account keys, or private credentials (all excluded in `.gitignore`).
2. Push this repository to GitHub:
   ```bash
   git init
   git add .
   git commit -m "Initial SwasthyaVaani hackathon submission"
   git branch -M main
   git remote add origin <your-github-repo-url>
   git push -u origin main
   ```
3. **Deploying with Full-Stack Support (Render, Railway, Cloud Run, Fly.io, or Docker Host):**
   - Build command: `npm install && npm run build`
   - Start command: `NODE_ENV=production node server.ts` (or deploy via the included `Dockerfile`)
   - Set optional `GEMINI_API_KEY` in your host's environment/secrets panel.
   - If using Firebase Google Sign-In on a custom domain, add your deployed domain under **Firebase Console → Authentication → Settings → Authorized domains**.

## Healthcare Safety
SwasthyaVaani uses AI solely for speech transcription and structured record organization — never medical diagnosis or prescription. All clinical alerts are driven by transparent, configurable rules and require human verification before confirmation.
