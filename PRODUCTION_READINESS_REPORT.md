# MathLens AI — production audit and implementation report

Audit began 14 November 2026; completed 15 November 2026 (Asia/Calcutta).

**Live integration incident, 15 November:** the user reproduced a DOCX import that lost Venn diagrams and equation objects. The deployed API still exposes the old health response; the Git branch's old DOCX route uses mammoth.extractRawText, matching the screenshot's fallback warning. Local code/build verification did not establish live deployment. The connected application is **NOT READY for diagram-preserving document review** until the updated backend is published and deployed, and the original question-bank DOCX is re-imported and checked. The user's original DOCX has not yet been supplied here.

Added authenticated /api/scans/capabilities (visualDocumentVersion: 2), a mobile pre-upload compatibility check, validation that imported documents contain preserved pages, and an incomplete-import notice/export guard for old DOCX/PDF scans. These prevent silent text-only success; they do not substitute for deploying the rendering pipeline. After deployment, /health must return features.visualDocuments: 2. Manual Render deployment builds a repository commit, not this working directory.

Local-build workflow update: at the user's request, local release builds again use the existing project debug keystore for installable test APKs. Run the original Gradle assembleRelease command; output is app-release.apk. EAS login is optional and is not required for this workflow. The unsigned-artifact and removed-debug-signing findings below describe the earlier audit state, superseded by this testing-workflow change. Store distribution still requires the application's private release key.

**Outcome: READY FOR STAGING TESTING.** The code changes are implemented in the existing repository. This is not a production deployment or a claim that every device and document has been tested.

## A. Audit findings

The initial findings were recorded before implementation in [PRODUCTION_AUDIT.md](PRODUCTION_AUDIT.md). The stack was verified as Express/Mongoose/Gemini, React/Vite, and Expo/React Native with an existing Android native project.

| Priority | Finding and root cause | Resolution |
|---|---|---|
| P0 | A known JWT default could be used in production; configuration imported a sibling application's secrets and overwrote deployment variables | Production startup fails without a strong secret, database URI and explicit CORS origins. Removed sibling environment loading and override behavior. |
| P1 | Export paths stripped commands/braces, corrupting mathematics; Word omitted actual diagrams | Shared Markdown/MathML AST formatting, clean Unicode math, selectable PDF text and Word paragraphs/tables/images. Saved source LaTeX remains intact. |
| P1 | Existing entitlement helper was not enforced; simultaneous requests could exceed quota | Atomic MongoDB reservations with expiry, commit on success and release on failure. Applies to new cloud scans and local scan synchronization; duplicate local sync IDs remain idempotent. |
| P1 | Payment marked paid before entitlement update; missing webhook/capture checks | Raw-body HMAC webhook, captured status/amount/currency validation, provider verification for checkout, atomic entitlement/idempotency update and retryable payment-record completion. Renewal preserves unused paid time. |
| P1 | Known backend, web and mobile dependency advisories | Compatible dependency updates and narrow overrides; all three final npm audits report zero advisories. |
| P1 | Unbounded processing admission and insufficient document validation | Processing admission caps, image batch/pixel bounds, ZIP expanded-size/entry bounds, strict XML parsing, external-resource/active-content rejection and non-root Docker execution. |
| P1 | Mobile local queue was shared across accounts; tokens persisted in plain AsyncStorage | Account-scoped serialized queues, owner validation at API, pinned sync token, SecureStore migration on native platforms and session-expiry handling. |
| P1 | Android release configuration used the sample debug signing key | Removed release debug-signing fallback. EAS injects existing release credentials; local release is unsigned unless signing is configured. Native version aligned with app version. |
| P2 | All preview pages fetched/mounted simultaneously | Web and mobile load one requested page; web revokes object URLs and cancels obsolete requests. |
| P2 | Empty/error/loading states were inconsistent; save badge overstated persistence | Shared skeletons, retry controls, accurate state labels, pending edit tracking, mobile draft recovery and save before reconstructed export. |
| P1 | Overlapping mobile saves could remove a newer local draft before its request succeeded | Retain all unacknowledged fields, serialize draft storage and drain edits through a single save operation. Added retry and recovery tests across reload. |
| P1 | AI, copy and mobile share used the Visual tab's metadata object as text | Select the active textual representation or recognized-text fallback. Browser tests now exercise these actions from Visual on mobile and web. |
| P2 | Mobile solution heading overlapped its copy button on a 360px viewport | Allow the header controls to wrap and constrain the title width. Screenshot review and a geometry assertion verify the corrected layout. |
| P2 | Search accepted arbitrary regular expressions; history inaccessible beyond first page | Escaped/bounded search, finite pagination, debounced server search and load-more controls. |
| P2 | Admin totals derived from only the displayed 200 accounts | Database counts now cover all accounts and consider paid expiry; admin display remains the latest 200 accounts. |
| P2 | Authentication/support inputs and OTP concurrency insufficiently constrained | Type/length validation, route rate limits, explicit JWT algorithm, atomic OTP attempts and one-time consumption. |
| P2 | Export font silently lacked a subscript character | Bundled DejaVu Sans with its license; PDF checks actual character coverage before rendering. |
| P3 | Development state tracked in Git; mobile tabs clipped on a small browser viewport | Expo state removed from tracking while local files remain; ignore rules added; explicit safe-area tab-bar height. |

## B. Architecture

The existing OCR pipeline remains: input validation → PDF/image normalization → Gemini transcription → page rendering and diagram extraction → private GridFS storage → authenticated preview → editing → export.

Original-layout PDF exports return the stored source PDF bytes. Reconstructed PDF and DOCX share export block selection, saved-edit handling, image-link validation and asset reads. Missing assets fail the request instead of returning a document with missing graphics. Ambiguous paragraph reflow or reordered questions requires review; an original-layout export remains available.

MongoDB holds the actual page/crop/PDF binaries. Local temporary conversion files are cleaned after processing. The existing ownership checks and visual index migration were retained and exercised with a real MongoDB test process.

Payment entitlement and the credited order ID are written atomically to one User document. If updating the separate Payment record fails, a signed retry repairs it without extending the subscription twice. Webhook events supported here are payment.captured and order.paid. Refund/cancellation policy was not invented or changed.

## C. Export improvements

MathJax compiles TeX into MathML nodes. A recursive converter handles fractions, nested radicals, exponents/subscripts, roots, matrices, sums/integrals, relations, Greek letters, common blackboard sets and binomials. A balanced lexer protects undelimited commands before Markdown parsing. Unsupported/malformed equations return a useful error instead of leaking raw commands or silently deleting notation.

Markdown is parsed into headings, paragraphs, styled runs, lists and tables. PDF text remains selectable/searchable; DOCX uses paragraphs, headings, runs, tables and embedded PNG images. These exports use readable Unicode notation rather than native Word equation objects. Fonts are not embedded in DOCX, so Word uses its font substitution if DejaVu is unavailable.

Examples verified include (1+√(x₁))/((α²)/(β)), A ∩ B, A ∪ B, ∫, ∑, and y=x². Currency remains literal. Saved LaTeX edits retain question prose; edits to questions containing separate table paragraphs retain table and diagram associations.

Actual intersection Venn, union Venn and graph images were verified in three-page PDF and Word outputs. The DOCX opened and converted correctly with LibreOffice 26.8.3.1; its resulting PDF was visually inspected. Microsoft Word itself was not available.

Reviewable outputs:

- [Reconstructed PDF](backend/.verification/production/reconstructed.pdf)
- [Reconstructed Word document](backend/.verification/production/reconstructed.docx)
- [Searchable PDF text](backend/.verification/production/reconstructed.txt)
- [Word output opened/rendered by LibreOffice](backend/.verification/production/word-reconstructed.pdf)
- [Live OCR verification results](backend/.verification/production/live/verification.json)

## D. UI/UX improvements

Retained the existing MathLens name, logo, navy/blue palette, cards, typography system and existing reduced-motion press/screen animations.

Web changes cover dashboard/history loading, paged visual results, editor/save state, AI waiting state, export feedback, billing error handling, support submission, admin retry states, keyboard focus rings, long headings and narrow-screen layouts. Mobile changes cover home/history/analytics skeletons, retries, paged results, AI skeletons, draft recovery, secure sessions, profile wording and bottom-tab sizing.

Skeleton animations respect reduced motion; mobile skeleton animations stop when their screen loses focus. Scan processing uses actual busy states; no fabricated percentages or invented processing stages were introduced.

Browser checks exercised 360, 768 and 1440 pixel layouts with a long title, page navigation, edits, save state, retry, copying and AI from the Visual tab. Expo web checks also cover login, home, library, analytics, profile and results at 360 pixels, overlapping save failures, persisted drafts after reload, retry, save before PDF download, Word solution download, and expired-session logout. Clipboard/share requests are captured by test doubles; these checks do not substitute for native camera/gallery/sharing tests.

## E. Performance and reliability

- At most one document preview image is requested/displayed at a time instead of up to 12. This is a request/concurrency bound, not a measured claim about device RAM.
- OCR/document and export admission pools are bounded. Requests receive retryable busy responses instead of an unbounded queue.
- Image batches are capped at 40 MB in aggregate and decoded images at 40 megapixels; preview/export image dimensions are bounded.
- DOCX archives are bounded to 3,000 entries, 80 MB expanded total, and 8 MB per XML part before conversion.
- Native tokens use SecureStore; failed edit drafts survive navigation/reopen; completed shared export temporary files are removed.
- The synthetic three-page reconstructed PDF is approximately 53 KB and DOCX 45 KB. The local export plus text/raster verification took about 0.4 seconds. This is a small-fixture measurement, not a production throughput benchmark.
- Final web JS bundle is 276 KB / 89.1 KB gzip; CSS is 23.1 KB / 5.58 KB gzip.
- Initial Android release assembly passed in 4m48s. The resulting unsigned APK is roughly 77 MB; the follow-up rebuild includes the later draft, Visual-tab and layout fixes.

## F. Modified files

The exact file inventory and purpose groups are in [PRODUCTION_CHANGED_FILES.md](PRODUCTION_CHANGED_FILES.md). It separates this audit's changes from changes already present when this audit began. Existing user changes, including branding assets, were retained.

No ZIP was created. No commit or deployment was performed. The only staged changes are removal of four machine-specific mobile/.expo files from tracking; their local copies remain.

## G. Testing report

Commands executed from the indicated directories:

    cd backend
    npm test
    node --test test/exportFormat.test.js
    node --test test/validateDocx.test.js
    node scripts/verify-production-exports.mjs
    node scripts/verify-production-import.mjs --live-ocr
    node scripts/verify-production-import.mjs --recorded-ocr
    npm audit --json

On this Windows host, LIBREOFFICE_BIN was set to the verified local LibreOffice console executable in backend/.verification/libreoffice/program/soffice.com. The converter was obtained from the official installer and its SHA-256 checked against the winget manifest. Poppler and MongoDB test binaries were local test dependencies.

    cd mobile
    npm test
    npx expo export --platform android --platform web --output-dir dist-production
    npx expo-doctor
    npm audit --json
    eas whoami

    cd mobile/android
    gradlew.bat :app:assembleRelease --no-daemon

    cd web
    npm run build
    npx playwright test
    npm audit --json

Native build environment: JDK 17 and the installed Android SDK. Browser tests use the installed Microsoft Edge via Playwright and a local static server for Expo's web bundle.

Results:

- Backend: **54 passed, 0 failed, 0 skipped** (follow-up full run, 37.3s). Includes real Express/auth/MongoDB/GridFS/Poppler, real LibreOffice conversion, ownership, rollback, reconnect, deletion, edit association, export AST and signed payment recovery tests. The added HTTP round trip exports Word with two embedded diagrams, imports that DOCX through LibreOffice, verifies stored diagrams and reconstructed/original PDFs, then checks deletion cleanup.
- Mobile draft persistence: **4 passed, 0 failed**. Covers first/second save failures, same-field and cross-format overlapping edits, delayed storage cleanup and late draft reads.
- Browser: **7 passed, 0 failed** (final follow-up full run, 13.0s). External APIs and download payloads are mocked for browser state/layout tests; actual API persistence/auth and PDF/DOCX contents are covered separately by the backend tests.
- Web build: passed.
- Android and Expo web bundles: passed.
- Native Android release assembly: passed again after the final fixes (1m28s, exit code 0). The updated artifact is 77,318,320 bytes and unsigned, not a production-signed release.
- npm audit: zero reported vulnerabilities in backend, web and mobile.
- Expo Doctor: 20/21 passed. Remaining warning concerns checked-in native folders plus app.json configuration; EAS does not automatically synchronize those native settings. This warning is retained rather than suppressed.
- Live Gemini: both PDF and converted DOCX passed with three stored diagram assets, no page fallbacks, required symbols intact, original PDF byte equality and reloaded GridFS assets after database reconnect. PDF run 62.1s; DOCX run 54.3s. A provider 503 occurred during the DOCX run; configured fallback recovered successfully.
- The saved live transcripts were then replayed through the final font/export implementation, with fresh GridFS storage/reconnect and searchable PDF text checks. Both PDF and DOCX paths passed again without further provider calls.
- Earlier failures found during work were repaired: export route wiring caught by browser tests, currency delimiter ambiguity, grayscale images incorrectly excluded by a test counter, missing Unicode font glyph and the Windows LibreOffice version probe hanging. The probe now uses the console executable with a timeout.
- The follow-up interaction tests exposed the Visual-tab AI metadata bug; both clients were fixed and the affected tests pass. New test selectors were also adjusted to distinguish mounted inactive navigation screens and image alt text.
- Read-only deployed health check returned HTTP 200, but still includes the old gemini field removed from the local server. This is evidence that the tested local backend revision is not yet reflected by that endpoint; health alone does not establish feature compatibility.

Logs and screenshots are under backend/.verification and web/test-results. Follow-up evidence is in followup-backend-tests.log, followup-browser-tests.log, followup-expo-build.log, followup-web-build.log and followup-android-build.log. Those generated verification artifacts are ignored by Git.

## H. Production readiness

**READY FOR STAGING TESTING**

Before production release, complete these remaining gates:

The configured API at https://mathlens-ai-api-bhasker.onrender.com responded successfully during the follow-up, but its response shape differs from this repository's updated server. Deploy the tested backend before handing the new APK to a manager as an integrated release. Building an APK alone does not update the API.

1. Build and run the Docker image in staging; Docker is not installed on this host. Confirm its actual memory budget under concurrent representative OCR/conversion workloads. Container dependency availability is configured but the image itself was not executed here.
2. Configure production JWT, MongoDB, CORS, Gemini, email and Razorpay secrets. Verify real email delivery and Razorpay test-mode checkout/webhooks against the staged endpoint. Payment tests here used synthetic signed events, not real charges.
3. Sign with the existing release credential and test the APK on Android devices: camera permission/recovery, gallery/ML Kit, document picker, SecureStore migration, offline queue/drafts, downloads/sharing and low-memory behavior. No EAS account was logged in.
4. Review the checked-in native configuration warning before publishing. Keep app.json and native manifest/resources synchronized; the new SecureStore module was included successfully by native autolinking.
5. Legacy unowned offline queue entries are retained under their old device key but are not automatically uploaded into whichever account signs in. They require owner-confirmed migration. No pending data was deleted.
6. Verify long/complex real customer papers and documents with scripts beyond the bundled font. Unsupported glyphs and ambiguous diagram reassociation fail explicitly; they require a compatible configured font or review/re-import.

Automatic approval review blocked the command to install and launch the audit APK in the emulator, returning “blocked by policy” without a more specific reason. Consequently, native runtime testing of the updated APK is not claimed.

## I. Deployment and build procedure

Backend / Render:

1. Review these changes and select the intended repository revision for deployment.
2. Use the existing render.yaml Docker service, root directory backend, Dockerfile ./Dockerfile, health endpoint /health.
3. Set MONGODB_URI, a random JWT_SECRET of at least 32 characters, CORS_ORIGINS as comma-separated exact HTTPS web origins, TRUST_PROXY_HOPS=1 on Render, Gemini keys/models, ADMIN_EMAIL/ADMIN_PASSWORD, BREVO_API_KEY/EMAIL_FROM and Razorpay settings. Keep secrets in the service environment.
4. For local Docker validation, from repository root:

       docker build -t mathlens-api ./backend
       docker run --rm --env-file .env -e NODE_ENV=production -p 5000:5000 mathlens-api

5. Register /api/billing/webhook at the deployed API with the matching RAZORPAY_WEBHOOK_SECRET, enabling payment.captured and order.paid. Confirm capture settings and replay/idempotency in Razorpay test mode.
6. Check health, login, scan import, authenticated page fetch, reconstructed PDF/Word, original-layout PDF and deletion. Restart the service and verify old pages still load from GridFS. Back up MongoDB before production rollout.

Web (PowerShell):

    cd web
    npm ci
    $env:VITE_API_URL = 'https://mathlens-ai-api-bhasker.onrender.com/api'
    npm run build

Publish web/dist with SPA fallback to index.html and HTTPS. If using a same-origin /api reverse proxy, VITE_API_URL can be omitted. Add the actual web origin to backend CORS_ORIGINS.

Android APK / EAS:

    cd mobile
    npm ci
    eas login
    eas credentials -p android
    eas build -p android --profile preview

Reuse the existing com.aparaitech.mathlensai signing credential; do not replace it for an existing installation. The preview profile builds an APK. The production profile builds an AAB:

    eas build -p android --profile production

EAS injects release signing configuration for native projects; see [Expo Android build process](https://docs.expo.dev/build-reference/android-builds/) and [existing credentials](https://docs.expo.dev/app-signing/existing-credentials/). The locally generated mobile/android/app/build/outputs/apk/release/app-release-unsigned.apk is compile evidence and must be signed before installation/distribution.

For repeatable combined UI checks, build mobile/dist-production first, then run npx playwright test in web. Playwright starts the web development server and serves the exported Expo web bundle.

Parser and payment implementation references: [MathJax internal MathML model](https://docs.mathjax.org/en/v4.0/input/mathml.html), [Razorpay webhook validation](https://github.com/razorpay/markdown-docs/blob/master/webhooks/validate-test.md), and [DejaVu font license](https://github.com/dejavu-fonts/dejavu-fonts/blob/master/LICENSE).

## White-background branding update

Android launcher and splash resources were regenerated from the current mobile/assets images. Both native iconBackground and splashscreen_background, and their app.json equivalents, are white (#FFFFFF). Run npm run sync:android-branding from mobile after future branding changes, then the usual Gradle assembleRelease command. Native signing settings are preserved.
