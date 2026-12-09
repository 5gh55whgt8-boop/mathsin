# MathLens AI

**MathLens AI** is a cross-platform math and document capture workspace. It turns photos and documents containing printed or handwritten mathematics into editable text, Markdown, and LaTeX; keeps the source document available for visual review; and provides AI study actions and export formats from a shared account and scan history.

This repository is a JavaScript monorepo with three clients and one API:

| Project | Directory | Responsibility |
| --- | --- | --- |
| Mobile app | `mobile/` | Expo / React Native app for Android, iOS, and web-capable screens. Includes camera and file capture, on-device ML Kit quick OCR, account/workspace screens, and scan review. |
| Browser workspace | `web/` | React 19 application built with Vite. Connects to the same backend and account/scan data as mobile. |
| API and processing service | `backend/` | Express API for authentication, cloud OCR, scan persistence, AI actions, document visuals, exports, plans, and billing. |
| Deployment config | `render.yaml`, `backend/Dockerfile` | Render deployment definition and container build for the backend. |

> **Repository note:** Generated build output, installed dependencies, local uploads/storage, and `.verification/` artifacts may exist in a working checkout. They are not application source. See `.gitignore` before deciding what to commit or archive.

## Contents

- [Product overview](#product-overview)
- [Features](#features)
- [What makes the project distinctive](#what-makes-the-project-distinctive)
- [Architecture](#architecture)
- [Data and document lifecycle](#data-and-document-lifecycle)
- [Technology](#technology)
- [Repository map](#repository-map)
- [Local development](#local-development)
- [Configuration](#configuration)
- [API surface](#api-surface)
- [Tests and diagnostics](#tests-and-diagnostics)
- [Deployment and operations](#deployment-and-operations)
- [Security and privacy notes](#security-and-privacy-notes)
- [Known limitations](#known-limitations)
- [Project memory and future maintenance](#project-memory-and-future-maintenance)

## Product overview

The core workflow is: capture or upload a math page, recognize its content, review and edit the transcription, ask an AI action if needed, and export or revisit the result later. The product supports two recognition paths:

1. **Quick Scan (on-device):** Mobile uses Google ML Kit through the native Vision Camera ML Kit integration. This path recognizes text locally and can sync the resulting text to the account when available. It is fast and avoids sending the image to the cloud, but it is general text OCR and does not promise reliable mathematical structure or LaTeX.
2. **AI Scan (cloud):** The API sends image, PDF, or rendered DOCX page content to Google Gemini. The backend validates structured recognition results before storing a scan. This path is intended for math, equations, question papers, page structure, and visual descriptions.

The stored scan is the durable workspace item: recognized content and metadata live in MongoDB, and source page visuals are stored separately in MongoDB GridFS. Exports can use the transcription, reconstruct a document with preserved visual assets, or return the preserved source PDF.

## Features

### Capture and recognition

- Capture images using the mobile camera or choose images and documents from device storage.
- On-device text recognition using ML Kit for the Quick Scan path.
- Cloud recognition for images, PDFs, DOCX documents, and TXT documents.
- PDF processing page by page, with page and document limits enforced by the visual-document pipeline.
- Structured output fields for plain text, Markdown, LaTeX, blocks, questions, warnings, model/provider, and source metadata.
- OCR output validation and a second source-image review to catch incomplete or truncated page transcriptions before the scan is saved.
- Gemini model/key rotation, model fallback, retry/cooldown handling, configurable concurrency, and request/whole-scan timeouts.
- Clear uncertainty handling: unreadable symbols can be marked `[illegible]`; diagram descriptions and visual-position warnings are represented in scan data.

### Workspace and study tools

- Email/password registration with email verification code (OTP); JWT-based sign-in.
- Per-user scan history, pagination, search, type filtering, favorites, tags, edit, and delete operations.
- AI actions for **solve**, **explain**, **simplify**, **check**, and **similar** problem generation.
- Question-paper extraction and structured question/option representation.
- Account usage, trial, plan, and subscription status surfaces; admin support and plan controls.
- Support tickets with admin status/reply workflow.

### Documents and exports

- Export scan content as PDF, DOCX, Markdown, LaTeX, plain text, JSON, or printable HTML.
- Download the preserved source PDF separately from reconstructed PDF/DOCX exports.
- Reconstructed PDF and DOCX exports combine recognized content with cropped source visual assets where supported; page-level fallback information is retained where visual placement is uncertain.
- Export a set of images as a PDF, and export a generated solution as PDF or DOCX.
- Mobile sharing uses the platform share sheet; the browser downloads generated files.

### Plans, payments, and operations

- Trial/free scan accounting and Pro monthly entitlement scaffolding.
- Razorpay order creation, hosted checkout, signature verification, captured-payment validation, webhook handling, and idempotent entitlement updates.
- Brevo transactional email integration for registration verification codes.
- Health endpoint, startup configuration checks, rate limits, bounded processing capacity, and request logging that omits query strings.

## What makes the project distinctive

- **Two intentionally different OCR modes.** The app offers a local, quick text pass and a cloud, math-focused document pass, with different privacy, quality, and latency trade-offs.
- **Source and interpretation are kept separately.** The scan contains editable recognized content, while the original/canonical PDF and page previews are retained as visual evidence. This makes a scan inspectable and supports document reconstruction without pretending OCR is perfect.
- **Recognition is treated as a document-processing pipeline.** Multi-page input is split into pages, processed with bounded concurrency and timeouts, validated for completeness, and only then persisted and charged against usage.
- **Document export preserves actual source visuals.** Detected image/diagram regions are cropped from rendered source pages. If the position or detection is uncertain, the pipeline reports a page fallback rather than silently presenting a guessed crop as exact.
- **Operational failure cases are first-class.** Provider quota cooldowns, truncated model output, missing visual assets, malformed DOCX input, and billing retries have explicit handling and machine-readable error codes in relevant flows.

These are design goals and safeguards, not guarantees of perfect recognition or layout fidelity. Always review important equations and diagrams against the source.

## Architecture

```mermaid
flowchart TB
  subgraph Clients[Client applications]
    Mobile[Expo / React Native mobile app\nCamera · files · scan review · workspace]
    Quick[On-device ML Kit OCR\nQuick Scan text recognition]
    Web[React + Vite browser workspace]
    Checkout[Hosted checkout page\nserved by the API]
    Mobile --> Quick
  end

  subgraph API[Backend · Node.js 22+ / Express]
    HTTP[Express middleware\nHelmet · CORS · JSON · request logging]
    Auth[Auth routes + JWT middleware\nregistration · OTP · login]
    Scans[Scan routes\nlocal sync · image · PDF/DOCX/TXT]
    AI[AI action route\nsolve · explain · simplify · check · similar]
    Workspace[Workspace routes\nhistory · stats · tickets · admin]
    Exports[Export routes\nPDF · DOCX · MD · TeX · TXT · JSON · HTML]
    Billing[Billing routes + Razorpay webhook]
    OCR[OCR orchestration\npage splitting · retries · schema/coverage validation]
    Visual[Visual document pipeline\nrender · preview · region crop · reconstruction]
    Limits[Auth/action rate limits\nscan reservations · concurrency capacity]
    HTTP --> Auth
    HTTP --> Scans
    HTTP --> AI
    HTTP --> Workspace
    HTTP --> Exports
    HTTP --> Billing
    Scans --> Limits
    AI --> Limits
    Scans --> OCR
    OCR --> Visual
    Exports --> Visual
  end

  subgraph Storage[Persistence]
    Mongo[(MongoDB\nusers · scans · payments · tickets · OTP)]
    GridFS[(MongoDB GridFS\ncanonical PDFs · page previews · visual crops)]
    Disk[Temporary upload / conversion files\nuploads/ and OS temp directory]
  end

  subgraph Providers[External services]
    Gemini[Google Gemini API\nvision OCR and study actions]
    Brevo[Brevo SMTP API\nverification email]
    Razorpay[Razorpay API\norders · payment verification]
    Poppler[Poppler pdftoppm\nPDF page previews]
    ImageTools[Sharp / ImageMagick\nimage normalization and conversion]
  end

  Mobile -->|HTTPS / JSON / multipart| HTTP
  Web -->|HTTPS / JSON / multipart| HTTP
  Mobile -. local scan sync when signed in .-> Scans
  Scans --> Mongo
  Auth --> Mongo
  Workspace --> Mongo
  Billing --> Mongo
  Visual --> GridFS
  Scans --> Disk
  OCR --> Gemini
  Auth --> Brevo
  Billing --> Razorpay
  Billing --> Checkout
  Visual --> Poppler
  Visual --> ImageTools
```

### Runtime boundaries

- **Clients** handle presentation, input selection/capture, local ML Kit OCR where supported, and API calls. They do not contain provider secrets.
- **Express API** authenticates protected routes, validates inputs, applies limits, orchestrates processing, and scopes scan queries to the signed-in user.
- **MongoDB** stores account, scan, payment, OTP, and ticket records. Visual file bytes use a separate GridFS bucket (`mathlensVisuals`) with owner/scan metadata.
- **Gemini** is used by the backend for cloud OCR and AI actions. The configured provider key set and model list are rotated/fallback-managed in the backend service.
- **Brevo and Razorpay** are optional integrations that require their own server-side credentials and provider-side configuration.
- **Poppler** is an OS-level deployment dependency for PDF page previews. ImageMagick is used for certain image conversions; Sharp handles resizing, metadata, and image operations.

## Data and document lifecycle

### Cloud scan

1. The authenticated client uploads a file to `/api/scans/image` or `/api/scans/document` using multipart form data.
2. The API checks capacity and usage entitlement, validates the file type, and stages the upload temporarily.
3. Image/PDF/document content is sent to Gemini. PDFs are processed as individual original-resolution pages (up to 12 pages per upload in the current OCR configuration/implementation); pages are merged in source order.
4. The OCR service validates schema, transcript coverage, question/option inventory where applicable, and provider completion. Incomplete/truncated output is rejected rather than saved as a successful scan.
5. For visual documents, the backend creates a canonical PDF, page previews, and detected image/diagram crops. These bytes are stored in GridFS; their IDs and metadata are attached to the scan record.
6. The scan record is written to MongoDB and usage is committed. Temporary upload/conversion files are removed in cleanup paths.

### Quick Scan

1. The mobile app runs ML Kit locally against the selected/captured image.
2. The UI receives normalized text blocks and lines. This mode does not produce a reliable math-aware LaTeX transcription.
3. If cloud account sync is enabled, the client posts the text result to `/api/scans/local`. A `localSyncId` supports idempotent retries.

### Document export

The export route first loads a scan owned by the authenticated user. Text formats serialize its stored representation. `original-pdf` streams the canonical source PDF. Reconstructed PDF/DOCX formats use the stored transcription and, where available, source crops loaded from GridFS. If an asset required for a faithful export is missing, the export path can fail instead of silently dropping it.

## Technology

| Layer | Main technologies |
| --- | --- |
| Mobile | Expo SDK 57, React Native 0.86, React Navigation, Expo Camera/Image Picker/Document Picker, Vision Camera + ML Kit, SecureStore, AsyncStorage, KaTeX |
| Web | React 19, Vite 7, Axios |
| API | Node.js 22.13+, ES modules, Express 5, Mongoose 8 |
| Recognition and AI | Google Gemini API (vision OCR and text actions); Google ML Kit (local mobile text OCR) |
| Document processing | Sharp, pdf-lib, PDFKit, docx, MathJax, KaTeX/remark pipeline, Mammoth, Poppler; ImageMagick for selected conversions |
| Identity and safety | JWT, bcryptjs, Helmet, CORS allowlist, express-rate-limit, upload and processing limits |
| Data | MongoDB, GridFS |
| Email and billing | Brevo API, Razorpay API |
| Hosting | Render configuration is included; mobile release profiles are in `mobile/eas.json` |

## Repository map

```text
.
├── README.md
├── package.json                 # Root convenience scripts
├── render.yaml                  # Render service configuration
├── backend/
│   ├── src/
│   │   ├── server.js            # Express app, middleware, route mounting, startup
│   │   ├── routes/              # auth, scans, ai, exports, workspace, billing
│   │   ├── services/            # OCR, Gemini, visuals, exports, plans, email, payments
│   │   ├── models/              # Mongoose records
│   │   ├── middleware/          # Authentication and limits
│   │   ├── config/              # Environment and MongoDB configuration
│   │   └── checkout/            # Hosted Razorpay checkout page
│   ├── test/                    # Node test-runner API/service tests
│   ├── scripts/                 # Verification and live OCR utilities
│   └── Dockerfile
├── mobile/
│   ├── App.js
│   ├── src/screens/             # Auth, capture, result, history, workspace
│   ├── src/services/ocr/        # Native/web OCR adapters
│   ├── src/api/                 # API client and token store
│   ├── android/                 # Android native project
│   └── test/
└── web/
    ├── src/                     # React entry point and styles
    └── test/                    # Playwright browser tests
```

Key backend modules:

- `backend/src/services/openai.js` contains the cloud OCR orchestration despite its historical filename; provider requests are made through the Gemini service. Check imports and implementation before renaming it.
- `backend/src/services/gemini.js` manages provider requests, model discovery/availability, keys, and error classification.
- `backend/src/services/ocrFormat.js` defines expected OCR data and transcript validation/formatting.
- `backend/src/services/pdfPages.js` handles page-oriented PDF inputs.
- `backend/src/services/visualDocuments.js` creates/stores page visuals and extracted assets using GridFS.
- `backend/src/services/reconstructedPdf.js` and `reconstructedDocx.js` create reconstructed exports.
- `backend/src/middleware/limits.js` and `entitlements.js` cover processing limits and plan access.

## Local development

### Prerequisites

- Node.js **22.13 or later** and npm.
- MongoDB connection string (local MongoDB or MongoDB Atlas).
- Gemini API key(s) for cloud scanning and AI actions.
- Poppler (`pdftoppm`) available on `PATH` to generate PDF page previews. A deployment may configure `PDFTOPPM_BIN` explicitly.
- For all image conversions, install ImageMagick and make its `convert` executable available, or configure `IMAGEMAGICK_BIN`.
- Native mobile development requires the platform toolchain and an Expo development build for native ML Kit functionality. A standard Expo Go client does not include every custom native module.

### Configure secrets

Copy `backend/.env.example` to the environment file used by the backend. The configuration loader also reads the repository-root `.env` by default. Set at least:

```dotenv
NODE_ENV=development
PORT=5000
MONGODB_URI=mongodb://127.0.0.1:27017/mathlens
JWT_SECRET=replace-with-a-long-random-development-secret
GEMINI_API_KEYS=your-gemini-key
CORS_ORIGINS=http://localhost:5173,http://localhost:8081
```

Never commit real credentials. See [Configuration](#configuration) for service-specific settings.

### Start services

From the repository root, install dependencies in each app once:

```bash
npm --prefix backend install
npm --prefix mobile install
npm --prefix web install
```

Run each process in its own terminal:

```bash
# Terminal 1: API at http://localhost:5000
npm --prefix backend run dev

# Terminal 2: browser app (Vite prints the local URL)
npm --prefix web run dev

# Terminal 3: Expo development server
npm --prefix mobile start
```

For a physical phone, set `EXPO_PUBLIC_API_URL` in the mobile environment to the computer's LAN address, for example `http://192.168.1.20:5000/api`. The phone and development machine must be able to reach each other. For production, use HTTPS.

Root shortcuts are also available: `npm run backend`, `npm run web`, `npm run mobile`, and `npm run preflight`.

### First admin account

At startup, the backend calls `ensureAdmin()`. Configure the admin identity with `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and optionally `ADMIN_NAME`. Admin passwords should be unique and strong, and admin configuration must be set in the deployment secret manager.

## Configuration

The canonical list of recognized variables is in `backend/src/config/env.js`; use `backend/.env.example` as the starter template. Common settings:

| Variable | Purpose |
| --- | --- |
| `NODE_ENV`, `PORT`, `APP_NAME` | Runtime mode, listen port, and product display name. |
| `MONGODB_URI` (or `MONGO_URI`) | MongoDB connection URI. Production startup requires it. |
| `JWT_SECRET`, `JWT_EXPIRES_IN` | Signing secret and access-token lifetime. Production requires a non-default secret of at least 32 characters. |
| `CORS_ORIGINS` | Comma-separated exact browser origins; production requires explicit origins and rejects `*`. |
| `GEMINI_API_KEYS` | Comma-separated Gemini keys. Numbered `GEMINI_API_KEY_1`…`_20` and singular `GEMINI_API_KEY` are also recognized. |
| `GEMINI_OCR_MODELS` | Comma-separated model fallback order. `GEMINI_TEXT_MODEL` and `GEMINI_VISION_MODEL` can set preferred text/vision model lists. |
| `OCR_TIMEOUT_MS`, `OCR_TOTAL_TIMEOUT_MS`, `OCR_MAX_RETRIES`, `OCR_CONCURRENCY` | Per-provider timeout, whole-scan timeout, retries, and page concurrency. Defaults are 90 s, 540 s, 2 retries, and 2 pages. |
| `MAX_FILE_SIZE` | Upload byte limit; defaults to 20 MiB. |
| `PDFTOPPM_BIN`, `IMAGEMAGICK_BIN` | Optional paths to external document/image executables. |
| `FREE_SCAN_LIMIT`, `TRIAL_DAYS` | Trial entitlement defaults. |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Razorpay checkout and signed webhook integration. |
| `PRO_MONTHLY_AMOUNT`, `PRO_CURRENCY` | Pro price in the provider's smallest currency unit and currency code; defaults to 29900 INR minor units. |
| `BREVO_API_KEY`, `EMAIL_FROM`, `OTP_TTL_MINUTES` | Verification email configuration and code lifetime. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | Startup admin account configuration. |
| `EXPO_PUBLIC_API_URL` | Mobile API base URL, including `/api`, for example `http://localhost:5000/api`. |

The exact Gemini model availability depends on the configured API key/project and can change. Use `npm --prefix backend run diagnose:gemini` to check current configured access; this makes live provider requests and consumes quota.

## API surface

All application API routes are under `/api`. Protected routes require a bearer JWT unless noted. Exact request/response schemas are defined in `backend/src/routes/`.

| Route | Purpose |
| --- | --- |
| `GET /health` | API health and non-secret provider configuration summary. |
| `/api/auth/*` | `POST /register`, `/login`, `/otp/resend`, `/otp/verify`; `GET /me`. |
| `/api/scans/*` | `POST /image`, `/document`, `/local`; `GET /` and `/:id`; `PATCH /:id`; `DELETE /:id`; visual page/PDF/asset accessors. |
| `POST /api/ai/action` | AI study action for allowed action names and bounded input. |
| `/api/exports/*` | `GET /:scanId/:format`; solution export and image-to-PDF endpoints. Formats include `json`, `txt`, `md`, `tex`, `html`, `pdf`, `original-pdf`, and `docx`. |
| `/api/workspace/*` | Workspace statistics, plan/admin actions, and support tickets. |
| `/api/billing/*` | Status, order creation, payment verification, checkout session endpoints. |
| `POST /api/billing/webhook` | Razorpay signed webhook; signature is checked against the raw request body. |

The API may evolve; inspect route files before building integrations against undocumented fields. The API currently has no generated OpenAPI specification.

## Tests and diagnostics

Run the backend's offline Node test suite:

```bash
npm --prefix backend test
```

Mobile and web test assets are in `mobile/test/` and `web/test/`. The web Playwright config and app scripts are in `web/`; mobile tests use Node's test runner. Review their scripts and required environment before running a suite.

Backend preflight:

```bash
npm --prefix backend run preflight
```

Gemini connectivity/model diagnostic (uses live provider quota):

```bash
npm --prefix backend run diagnose:gemini
```

The live question-paper regression script also uses provider quota and expects a local PDF path:

```powershell
node backend/scripts/check-mathsinn.mjs "C:\path\to\paper.pdf"
```

It checks question/option coverage and writes local results under ignored temporary output. Compare mathematical samples to the source; a matching question count alone does not establish transcription fidelity.

## Deployment and operations

- `render.yaml` defines the hosted backend service and build/start configuration. Review it together with `backend/Dockerfile` before changing the deployment target.
- Production startup validates the JWT secret, MongoDB URI, and explicit CORS origins. MongoDB and GridFS must be reachable by the service.
- Install Poppler in the runtime image/service environment for PDF preview generation. The backend can report a visual-preview error if `pdftoppm` is absent.
- Configure persistent storage or managed object storage according to deployment needs. Temporary uploads are cleaned up, while durable visual assets are stored in MongoDB GridFS.
- Configure Gemini, Brevo, and Razorpay credentials in the hosting provider's secret manager. Set Razorpay webhook URL/secret on the provider side if webhooks are used.
- The backend health endpoint is `GET /health`. It reports configured Gemini key count and preferred model names, not the keys themselves.
- Keep API, mobile `EXPO_PUBLIC_API_URL`, browser origin allowlist, and hosted checkout origin aligned when deploying a new environment.

## Security and privacy notes

- Cloud scan documents and AI-action content are sent to Google Gemini. Do not describe cloud scans as on-device/private processing.
- Quick Scan uses local ML Kit recognition. A scan may be sent to the API later when account sync is requested.
- JWTs are bearer credentials; the mobile app stores its token using the configured token store. Protect production secrets and use HTTPS.
- Scan list/read/update/delete and visual-file routes are scoped to the authenticated owner. Admin-only operations use role checks.
- Registration OTPs are stored as hashes, expire, and have bounded verification attempts. Payment webhooks require HMAC signature validation; entitlement updates use an order idempotency record.
- Local `.env`, uploads, storage, verification outputs, and generated build artifacts are ignored by Git. Never add credentials or real user documents to tracked fixtures.
- OCR and reconstructed layout are probabilistic. Verify high-stakes math, exams, and diagrams against the source before relying on or distributing an export.

## Known limitations

- Cloud OCR depends on Gemini model availability, configured key quotas, network access, and provider behavior. A valid key does not guarantee every model is enabled for that project.
- Multi-page OCR can be slow; current defaults allow up to nine minutes for a whole scan. Large or dense papers may exceed output or provider limits.
- ML Kit Quick Scan is general text OCR, not a full equation-layout recognizer. It should not be treated as equivalent to cloud math OCR.
- Diagram detection, crop boundaries, and reconstructed layout can be uncertain. The source PDF is preserved separately so the result can be checked.
- PDF previews require Poppler in the backend runtime. Some formats also rely on ImageMagick conversion support.
- Billing depends on provider account configuration, webhook delivery, price/currency configuration, and live payment-provider availability.
- The app is a monorepo but the clients are independently built/deployed; API compatibility must be considered when releasing client and server changes.

## Project memory and future maintenance

This section is intended as a quick orientation when returning to the project after a long break.

### The essential mental model

MathLens is not only an OCR screen. It is a **capture → recognize → validate → store → review/edit → act/export** pipeline. The scan record is the user-facing unit; the visual source assets are related files, not the recognized text itself. Keep those two representations linked and preserve ownership checks across every route.

### Where to start when changing something

1. Find the user-facing screen in `mobile/src/screens/` or the browser entry in `web/src/`.
2. Find its API call in `mobile/src/api/`, `mobile/src/services/`, or the web client code.
3. Find the matching route in `backend/src/routes/`.
4. Follow processing into `backend/src/services/` and the Mongoose schema in `backend/src/models/`.
5. Update the tests that cover the route/service and document any environment or deployment dependency in this README.

### Historical context already present in the repository

The previous README describes the build as progressing through four phases: authentication and image scanning; document input and organization; AI math actions and question-paper schemas; then cloud sync, multi-client workspace, plans, exports, and operations. It also calls out a v4.1 photo export change: new image scans retain the original uploaded photo for visual exports, while older scan records may not have that source. Preserve this compatibility detail if changing legacy export behavior.

Detailed implementation and release notes also live in `DOCUMENT_IMPORT_REPORT.md`, `PRODUCTION_AUDIT.md`, `PRODUCTION_CHANGED_FILES.md`, and `PRODUCTION_READINESS_REPORT.md`. Treat them as dated snapshots, not necessarily as the current source of truth; confirm their claims against code and deployment configuration.

### Before reviving or handing off the project

- Check `git status`, branch, recent commits, and deployment environment before editing or releasing.
- Read `backend/.env.example`, `backend/src/config/env.js`, and `render.yaml` for current runtime configuration.
- Confirm Node, Expo, MongoDB, Gemini model/key access, Poppler, and ImageMagick compatibility in the target environment.
- Run the relevant offline tests and a small end-to-end scan using non-sensitive sample material.
- Recheck provider pricing/model names, Expo SDK support, and payment/email settings; external services change over time.
- Write future decisions, migrations, and known production incidents into version-controlled docs with dates so this README remains useful as project memory.

---

**Project name:** MathLens AI  
**Repository shape:** mobile + web + backend monorepo  
**Primary backend entry point:** `backend/src/server.js`  
**Primary durable data store:** MongoDB (including GridFS visual assets)
