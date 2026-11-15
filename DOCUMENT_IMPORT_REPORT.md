MathLens AI document preservation implementation report - 14 November 2026

The repository now has a versioned multimodal pipeline and separate reconstructed and original-layout PDF exports. A live Gemini check of a two-page, three-question paper retained the Venn diagram, graph, mathematical notation, diagram descriptions and page order. This is verified functionality within the limits below; the entire release is not certified production-ready.

**Root causes found**

- The pending visual patch returned the canonical source PDF for every PDF export with visual metadata. That preserved graphics but did not reconstruct recognized text or incorporate edits.
- OCR blocks lacked durable page IDs, reading-order IDs and links to diagram assets. A source preview alone could not support reconstruction.
- Both clients used the existence of PDF pages to select Visual, classifying ordinary text PDFs as visual documents.
- The plain OCR fallback did not explicitly request diagram descriptions.
- Real Gemini responses used conventional 0-1000 bounding boxes despite a prompt requesting normalized arrays. The final schema uses named left/top/right/bottom coordinates with enforced 0-1 bounds. Arrays remain readable for existing/internal fixtures.
- Windows Arial lacks union, membership, empty-set and subscript glyphs. Rendering a Unicode string with that font produced missing-character boxes. PDF fonts now pass a mathematical glyph-coverage check.
- A pre-existing compound sparse unique index on user + raw.localSyncId indexed all cloud scans because user always exists. This caused duplicate-key errors on the second cloud scan for a user. A partial unique index now applies only to string localSyncId values; startup builds it before dropping the obsolete sparse index.

**Architecture and export behavior**

PDFs remain binary canonical PDFs. DOCX uses the existing LibreOffice conversion path to obtain a faithful PDF that includes Word drawings, shapes, charts, media, equations and tables to the extent LibreOffice renders them. TXT keeps the existing text OCR workflow. Existing image OCR still uses its previous provider workflow; ordinary PNG/JPEG previews can now be preserved without Poppler.

Each OCR block has a stable id, page and reading order. Each detected visual region links to its associated block. Poppler renders source pages at up to 2000 pixels; sharp crops actual diagram pixels, including labels, from those rendered pages. Crops start with a 5% page-relative margin and expand individual edges that still intersect dark source ink. If clipping cannot be resolved within the bounded expansion, the page uses the explicit full-page fallback. Images are never synthesized from descriptions. Original PDFs, page PNGs and cropped PNGs live in MongoDB GridFS, with owner and scan metadata and references in the Scan record. Render disk is used only for conversion scratch files. Existing image originals also retain their pre-existing local storedFile behavior; their preserved PDF/page/crop assets are durable.

The visual metadata version is 2. Pages contain dimensions, block references, detection status and a fallback flag. Assets contain GridFS IDs, page, blockId, kind, bounds and confidence. OCR text, Markdown, LaTeX, questions and warnings remain separate and editable. Question/diagram association is the visual asset's blockId plus page; repeated question numbers across pages are therefore distinguishable.

- GET /api/exports/:scanId/pdf reconstructs recognized content, renders mathematical LaTeX as vector SVG paths, and embeds actual diagram images after their linked block. Images stay with their source page's ordered content, rather than moving to an appendix.
- GET /api/exports/:scanId/original-pdf returns the canonical source layout, preserving original PDF vector graphics. For DOCX this is the LibreOffice-rendered PDF. It excludes OCR edits and is labeled accordingly in both clients.
- Low-confidence, invalid, missing or disputed region positions cause an explicit warning and full-source-page fallback beside that page's transcription. They never silently produce a text-only replacement.
- A missing required stored image stops reconstructed export with VISUAL_MISSING before a PDF is returned.
- Existing text-only scans still export. Older visual version-1 scans can use Original layout; reconstruction returns an explicit request to re-import because those records lack diagram associations.

Saved Text/Markdown edits are used when block paragraph boundaries and order are retained. Untouched blocks keep their existing equations. Saved LaTeX updates the corresponding rendered equations while retaining the question prose. Changed paragraph counts and reordered numbered questions return an explicit association-review error rather than guessing which diagram belongs to the new text. Arbitrary document restructuring is not supported by these whole-format editors. Original-layout export always excludes edits.

Both clients expose Text, Markdown, LaTeX and Visual for documents with stored previews. Visual is read-only and selected automatically only when meaningful visuals/descriptions were detected. Web uses authenticated blob requests; mobile uses the authenticated API client to load PNG data, with loading, error and retry states. Export flushes mobile pending edits; web saves the active editable representation before reconstruction.

Asset/page/source routes require the existing authentication and scan ownership checks. Client patches cannot supply or replace trusted visual references. Uploaded files retain the configured 20 MB default upload limit and a 12-page limit. Canonical PDFs are capped at three times the upload limit; aggregate canonical/preview/crop storage is capped at six times it. Conversion processes use argument arrays, isolated temporary directories and timeouts. Partial uploads and scan-write failures roll back GridFS files; deletion removes canonical PDF, page previews and crop files, and reports storage cleanup failures. Missing files have controlled errors. Authentication, AI actions, billing and administration routes have not been replaced.

**Exact source files changed or added during this task**

| File | Change |
| --- | --- |
| .gitignore | Excludes local verification output, conversion upload/storage directories and the Android verification bundle. |
| backend/package.json | Adds runtime fontkit, mathjax-full, sharp, svg-to-pdfkit; test-only jszip, mongodb-memory-server and node-poppler. |
| backend/package-lock.json | Locked dependency changes. |
| backend/src/models/Scan.js | Version-2 visual metadata, stable block IDs/pages/order, saved export representation and corrected partial local-sync index. |
| backend/src/services/ocrFormat.js | Named visual-region schema, retained page associations, diagram disagreement fallback and repeated question-number normalization. |
| backend/src/services/openai.js | Requests regions alongside faithful OCR; restores explicit descriptions in plain fallback and logs validation fallback reasons. Existing model/key rotation and study actions remain. |
| backend/src/services/visualDocuments.js | Extends the pending source-PDF store with real crops, ownership metadata, storage bounds, rollback, secure retrieval and cleanup. Fixes Windows LibreOffice profile URLs. |
| backend/src/services/reconstructedPdf.js | New reconstruction service, validated Unicode font selection, MathJax equation rendering, actual image embedding and edit/association checks. |
| backend/src/services/scanIndexes.js | New create-before-drop migration for the defective cloud-scan index. |
| backend/src/routes/scans.js | Stores page-linked OCR and images together; adds private crop access; tracks saved representation; protects visual links and avoids Poppler for ordinary image previews. |
| backend/src/routes/exports.js | Separate original/reconstructed PDFs; uses saved text and verified fonts for legacy/solution PDFs. |
| backend/src/server.js | Exports the Express app for HTTP tests and applies the scan-index migration at startup; direct node startup remains supported. |
| backend/test/fixtures/mathPaper.js | Reproducible two-page vector mathematics PDF, Venn/graph PNGs, inline-image DOCX and genuine VML Word-shape DOCX generator. |
| backend/test/visualDocuments.test.js | Preservation, glyph/symbol, edit, equation, association, fallback, legacy, image and DOCX fixture tests. |
| backend/test/visualApi.test.js | Real MongoDB/GridFS + Poppler HTTP ingestion, reconnect, auth, rollback, TXT, PNG and scanned-PDF tests; both exports, extracted saved text/symbols, missing files and complete cleanup. External Gemini is explicitly stubbed in this test. |
| backend/scripts/verify-visual-paper.mjs | Reproducible live or fixture OCR acceptance runner and inspectable PDF/PNG outputs. Run from backend. |
| mobile/package.json | Aligns expo, expo-dev-client, expo-image-picker, expo-sharing and expo-splash-screen to SDK 57's checked versions. |
| mobile/package-lock.json | Locked SDK compatibility changes. |
| mobile/src/screens/ResultScreen.js | Authenticated cross-platform previews, loading/retry, detection-based default, distinct PDF labels and pending-edit save queue. |
| web/src/main.jsx | Detection-based default, representation labels, distinct PDF modes, pre-export save and blob-error decoding. |
| web/dist/index.html | Rebuilt web entrypoint. |
| web/dist/assets/index-7TuMZ0Yh.js | Generated web JS; replaces index-CGyk58Bw.js. |
| web/dist/assets/index-swP0ALKD.css | Generated web CSS; replaces index-BL6sjFPY.css. |
| DOCUMENT_IMPORT_REPORT.md | This report, deployment instructions and exact branding references. |

The working tree already contained changes to backend routes/models/server, deployment files, mobile API/scan/native OCR files, logos, Expo state, web styles and visual helper files. Those existing changes were retained. The existing backend/Dockerfile, backend/.dockerignore and render.yaml were inspected and retained, rather than replaced with a new deployment. Unused pending documentVisuals.js and visualPdfStore.js helpers remain; active routes use visualDocuments.js. No logo, signing, package identifier or native Android source was changed in this task.

**Commands actually executed and results**

| Command/check | Result |
| --- | --- |
| cd backend; npm test (before changes) | 29 passed. |
| cd backend; npm test (final expanded suite) | 42 passed, 0 failed, 1 skipped; 43 tests total. LibreOffice conversion is the explicit skip. |
| cd backend; node --test test/visualApi.test.js | Passed against isolated MongoDB 8.2.6, actual GridFS streams, real Poppler and actual HTTP endpoints. Canonical original export was byte-identical to the input PDF. |
| cd backend; node scripts/verify-visual-paper.mjs --live-ocr | Live Gemini: two source pages, three numbered questions, two detected/cropped visuals, two reconstructed pages, no fallback pages. |
| cd backend; node scripts/verify-visual-paper.mjs --recorded-ocr | Final crop-completeness verification reused the recorded live OCR, expanded clipped edges, and produced two pages with both complete diagrams and no fallback. |
| Programmatic PDF inspection using pdf-lib, Poppler pdftotext and local PyMuPDF | Actual embedded diagram images found; edited text and Unicode symbols recovered from reconstructed PDF; source vector PDF contained no raster images before reconstruction. |
| Visual inspection of rendered source/reconstructed PNGs | Venn circles/labels and the graph/axes were visible in their associated question pages. |
| node --check over backend/src/**/*.js | 31 files, no syntax failures at the recorded syntax pass. |
| cd web; npm ci; npm run build | Vite production build passed. |
| cd mobile; npx expo install --check | Initially flagged five packages; after alignment, dependencies up to date. |
| cd mobile; npx expo export --platform android --output-dir dist-verification | Passed: Metro bundled 1392 modules and generated the Android Hermes bundle and assets. This is not an APK/native Gradle verification. |
| cd mobile; eas build --platform android --profile preview --non-interactive | Failed before build: Expo account login or EXPO_TOKEN required. No APK was produced. |
| cd mobile; npx expo prebuild --help | Confirmed SDK 57 supports --no-clean; no prebuild/native regeneration was performed. |
| git diff --check | Passed after normalizing generated HTML line endings. |

The live artifacts are under backend/.verification/: source.pdf, reconstructed.pdf, source-1.png, source-2.png, reconstructed-1.png, reconstructed-2.png, ocr.json, ocr.txt, ocr.md, ocr.tex, stored-document.json, crop PNGs, inline-venn.docx and word-shapes.docx. They are deliberately ignored local verification output, not production asset storage. The reusable fixture generator is tracked source. Python PyMuPDF 1.26.6 was installed only under backend/.verification/python for local PDF inspection; it is not a runtime dependency.

The live sample retained A intersection B, A union B, membership/non-membership, empty set, radical, summation, integral, inequalities, pi, theta, superscript 2 and subscript 1. Text/Markdown contain their readable Unicode forms; LaTeX contains corresponding commands. Both diagram descriptions remained in OCR. This demonstrates the sample, not a guarantee of perfect OCR on arbitrary papers. Existing tests also continue to verify all answer options, source ordering, matrix notation, provider fallback/rotation and study-tool prose behavior.

**Render requirements**

Use the repository's Docker backend configuration in render.yaml (backend root, backend/Dockerfile, /health check). The Dockerfile installs LibreOffice Writer, Poppler, ImageMagick and DejaVu fonts, and uses Node 22 with npm ci --omit=dev. A source-only Render Node deployment does not install those system utilities. No Render deployment or Docker image build was performed here because Docker is unavailable on this host.

Keep existing MONGODB_URI, JWT, Gemini, payment, email and other settings. No new secret is required. Optional overrides remain LIBREOFFICE_BIN, PDFTOPPM_BIN, IMAGEMAGICK_BIN and PDF_FONT_PATH. On Docker the default executables and DejaVuSans.ttf path suffice. The MongoDB application user needs GridFS CRUD and createIndex/dropIndex privileges. Startup creates user_local_sync_unique with a string-only partial filter and removes the old sparse index only after the replacement succeeds. No database migration was run against production.

GridFS stores durable visual data in the existing MongoDB database. A Render persistent disk is not required for those assets. Backend uploads/storage directories still exist for the pre-existing temporary/original-image workflow. The verified API health request returned 200 from the isolated app server; this does not establish the deployed service's state. Docker/LibreOffice conversion must be exercised before promoting this release.

**Android build and branding**

mobile/eas.json preview is configured for an installable APK (buildType apk), internal distribution, with EXPO_PUBLIC_API_URL=https://mathlens-ai-api-bhasker.onrender.com/api. Production requests an app bundle. mobile/src/api/client.js uses that same backend fallback. mobile/app.json and the native project retain com.aparaitech.mathlensai. No native modules were added by the new preview UI; it uses installed expo-image, axios and existing filesystem/sharing modules.

After authenticating with eas login or supplying EXPO_TOKEN in your build environment, run from mobile:

    eas build --platform android --profile preview

Further EAS project/signing checks can occur after login; they were not reached, so no APK success is claimed. Device open/share, authenticated previews on a physical Android device, and native Gradle/APK behavior remain unverified.

| Branding element | Exact controlling source(s) |
| --- | --- |
| Android launcher icon configuration | mobile/app.json -> expo.icon -> mobile/assets/mathlens-app-icon.png |
| Android adaptive foreground | mobile/app.json -> expo.android.adaptiveIcon.foregroundImage -> mobile/assets/mathlens-mark.png |
| Android adaptive background | mobile/app.json -> expo.android.adaptiveIcon.backgroundColor (#071534) |
| Splash configuration | mobile/app.json -> expo.plugins entry expo-splash-screen -> mobile/assets/mathlens-mark.png, imageWidth 220, contain, background #F4F7FB |
| In-app logo | mobile/src/components/UI.js -> mobile/assets/mathlens-mark.png |
| Website logo | web/src/main.jsx -> /mathlens-mark.png -> web/public/mathlens-mark.png |
| Website favicon | web/index.html -> /mathlens-app-icon.png -> web/public/mathlens-app-icon.png |

This repository includes mobile/android, so native resources are also build inputs. Expo's documentation states that EAS does not automatically synchronize app-config properties when native directories are present: https://docs.expo.dev/versions/latest/config/package-json/ . Prebuild behavior is documented at https://docs.expo.dev/guides/adopting-prebuild/ .

The existing native launcher resources are mobile/android/app/src/main/res/mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_launcher.webp and ic_launcher_round.webp. Adaptive foregrounds use the same density directories' ic_launcher_foreground.webp. Adaptive definitions are mobile/android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml and ic_launcher_round.xml. Colors are in mobile/android/app/src/main/res/values/colors.xml; the launcher background drawable is mobile/android/app/src/main/res/drawable/ic_launcher_background.xml. Splash images are mobile/android/app/src/main/res/drawable-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/splashscreen_logo.png, referenced by mobile/android/app/src/main/res/values/styles.xml.

To change the logo while preserving native customizations: update the two PNG source assets and any intended app.json icon/splash fields. In a temporary copy of mobile using the same lockfile and updated assets, run the installed SDK 57 command:

    npx expo prebuild --platform android --no-clean --no-install

Review the generated diff. Copy only the intended launcher/adaptive/splash resources and necessary color/style changes back to the existing native project. Preserve signing, build.gradle, manifests, MainApplication and MainActivity. SDK 57's local CLI explicitly describes --no-clean as applying changes to existing folders instead of recreating them. Do not run the default regenerating prebuild on an unbacked native tree. Rebuild the APK afterward. The two web/public PNGs are independent copies; update them separately and run npm run build in web.

**Remaining limitations and release gates**

- LibreOffice is absent locally. DOCX media and real Word-shape fixture structure is verified, but DOCX-to-PDF rendering and visual fidelity (including charts/floating drawings) is not. That automated conversion test is skipped with the precise reason. Render/Docker conversion testing remains required.
- Reconstruction places raster diagram crops after associated blocks; it does not reproduce exact original columns/side-by-side positioning or provide a diagram editor. Original layout preserves PDF vector graphics and source positioning.
- Region detection is model-dependent. Confidence/coordinate/disagreement checks and full-page fallback reduce silent losses but cannot guarantee a model will identify every visual it fails to mention.
- Whole-format edits must retain block boundaries/order. Reflow/reordering requires explicit review or re-import. Rich Markdown is retained as edited text; this is not a full desktop typesetting engine. Unsupported/malformed LaTeX produces an explicit rendering notice while retaining source notation.
- Legacy visual version-1 records have no crop associations and require re-import for reconstruction; original-layout access remains available. Legacy scans without visual metadata retain their existing export path.
- Neither browser interaction automation nor physical Android UI/share testing was available. Production login/billing/admin flows were not exercised; their routes were left intact, and existing AI/provider regression tests pass.
- The APK build is blocked on Expo account authentication. Render deployment and restart/redeploy behavior have not been tested on the actual service. Durability was tested through a real MongoDB disconnect/reconnect, not a Render redeploy.
- npm's install audit still reports advisories in the existing dependency graph; no broad dependency/security upgrade was attempted as part of this document pipeline change.

No ZIP was created, no production database was modified and no deployment was performed.
