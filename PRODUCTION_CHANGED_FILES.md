# Changed-file inventory

This inventory covers the entire current working tree, including earlier uncommitted work. Source hashes were captured before this audit; pre-existing changes were preserved. Status is Git porcelain status (M modified, D removed from tracking/deleted, ?? new). Generated audit artifacts under backend/.verification, mobile/dist-production and web/test-results are excluded by ignore rules.

| Exact relative path | Status | Scope | Purpose |
|---|---|---|---|
| .gitignore | M | This audit | Exclude generated verification/build artifacts and machine-specific Expo state. |
| DOCUMENT_IMPORT_REPORT.md | ?? | Pre-existing; retained | Earlier document-import/branding work already present; retained. |
| PRODUCTION_AUDIT.md | ?? | This audit | Audit findings, implementation evidence, file inventory and deployment instructions. |
| PRODUCTION_CHANGED_FILES.md | ?? | This audit | Exact changed-file inventory and purpose. |
| PRODUCTION_READINESS_REPORT.md | ?? | This audit | Audit findings, implementation evidence, file inventory and deployment instructions. |
| backend/.dockerignore | ?? | Pre-existing; retained | Earlier document-import/branding work already present; retained. |
| backend/Dockerfile | ?? | This audit | Non-root conversion worker and bundled font in existing Docker deployment. |
| backend/assets/fonts/DejaVuSans.ttf | ?? | This audit | Bundled Unicode font and upstream redistribution license. |
| backend/assets/fonts/LICENSE-DejaVu.txt | ?? | This audit | Bundled Unicode font and upstream redistribution license. |
| backend/package-lock.json | M | This audit | Dependency/security updates and lockfile (this audit); existing dependency changes retained. |
| backend/package.json | M | This audit | Dependency/security updates and lockfile (this audit); existing dependency changes retained. |
| backend/scripts/verify-production-exports.mjs | ?? | This audit | Reproducible synthetic export/live or recorded import verification. |
| backend/scripts/verify-production-import.mjs | ?? | This audit | Reproducible synthetic export/live or recorded import verification. |
| backend/scripts/verify-visual-paper.mjs | ?? | Pre-existing; retained | Earlier document-import/branding work already present; retained. |
| backend/src/config/env.js | M | This audit | Production secrets, explicit CORS configuration and deployment environment precedence. |
| backend/src/middleware/auth.js | M | This audit | Explicit JWT algorithm and subject validation. |
| backend/src/middleware/limits.js | ?? | Pre-existing; retained | Rate limits, bounded processing, atomic scan reservation/commit/release. |
| backend/src/models/Scan.js | M | Pre-existing; retained | Earlier document-import/branding work already present; retained. |
| backend/src/models/User.js | M | This audit | Payment idempotency keys and expiring scan reservations. |
| backend/src/routes/ai.js | M | This audit | AI entitlement and input validation. |
| backend/src/routes/auth.js | M | This audit | Account input validation. |
| backend/src/routes/billing.js | M | This audit | Captured payment verification and idempotent entitlement application. |
| backend/src/routes/exports.js | M | This audit | Shared clean PDF/DOCX export paths; image batch bounds. |
| backend/src/routes/scans.js | M | This audit | Scan quota, account-scoped local sync, input/query validation and processing cleanup. |
| backend/src/routes/workspace.js | M | This audit | Correct admin counts, trial limits and support validation. |
| backend/src/server.js | M | This audit | Fail-closed production startup, CORS, raw webhook, safe logs and errors. |
| backend/src/services/documentVisuals.js | ?? | Pre-existing; retained | Earlier document-import/branding work already present; retained. |
| backend/src/services/email.js | M | This audit | Email timeout, atomic OTP attempts and consumption. |
| backend/src/services/entitlements.js | M | This audit | Expired paid-plan handling. |
| backend/src/services/exportFormat.js | ?? | Pre-existing; retained | Balanced math lexer, MathJax MathML conversion and Markdown export AST. |
| backend/src/services/ocrFormat.js | M | Pre-existing; retained | Earlier document-import/branding work already present; retained. |
| backend/src/services/openai.js | M | This audit | Remove sensitive full provider error payload logging. |
| backend/src/services/payments.js | ?? | Pre-existing; retained | Signature checking, provider timeouts, retry-safe payment credit and webhook handler. |
| backend/src/services/reconstructedDocx.js | ?? | Pre-existing; retained | Word paragraphs, styled runs, headings, tables and linked actual images. |
| backend/src/services/reconstructedPdf.js | ?? | This audit | Shared asset validation, safe edit mapping, selectable clean PDF and glyph coverage. |
| backend/src/services/scanIndexes.js | ?? | Pre-existing; retained | Earlier document-import/branding work already present; retained. |
| backend/src/services/validateDocx.js | ?? | Pre-existing; retained | Bounded ZIP and strict XML safety validation. |
| backend/src/services/visualDocuments.js | ?? | This audit | Validate DOCX before LibreOffice conversion. |
| backend/src/services/visualPdfStore.js | ?? | Pre-existing; retained | Earlier document-import/branding work already present; retained. |
| backend/test/exportFormat.test.js | ?? | This audit | Regression fixture or automated verification. |
| backend/test/fixtures/mathPaper.js | ?? | Pre-existing; retained | Regression fixture or automated verification. |
| backend/test/fixtures/productionPaper.js | ?? | This audit | Regression fixture or automated verification. |
| backend/test/securityApi.test.js | ?? | This audit | Regression fixture or automated verification. |
| backend/test/validateDocx.test.js | ?? | This audit | Regression fixture or automated verification. |
| backend/test/visualApi.test.js | ?? | This audit | Regression fixture or automated verification. |
| backend/test/visualDocuments.test.js | ?? | This audit | Regression fixture or automated verification. |
| mobile/.expo/README.md | D | This audit | Removed from tracking; local machine files preserved. |
| mobile/.expo/dev/logs/export.log | D | This audit | Removed from tracking; local machine files preserved. |
| mobile/.expo/dev/logs/start.log | D | This audit | Removed from tracking; local machine files preserved. |
| mobile/.expo/devices.json | D | This audit | Removed from tracking; local machine files preserved. |
| mobile/android/app/build.gradle | M | This audit | Align native version and remove debug-key release fallback. |
| mobile/android/app/src/main/AndroidManifest.xml | M | This audit | Disable backup of private local app data. |
| mobile/app.json | M | This audit | Register SDK-compatible SecureStore plugin. |
| mobile/assets/mathlens-app-icon.png | M | Pre-existing; retained | Earlier document-import/branding work already present; retained. |
| mobile/assets/mathlens-mark.png | M | Pre-existing; retained | Earlier document-import/branding work already present; retained. |
| mobile/dist/_expo/static/js/android/AppEntry-a66858f17f64857c138947ddd2b1630b.hbc | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/02bc1fa7c0313217bde2d65ccbff40c9 | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/069d99eb1fa6712c0b9034a58c6b57dd | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/0747a1317bbe9c6fc340b889ef8ab3ae | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/0a328cd9c1afd0afe8e3b1ec5165b1b4 | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/1190ab078c57159f4245a328118fcd9a | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/140c53a7643ea949007aa9a282153849 | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/1681f34aaca71b8dfb70756bca331eb2 | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/1f77739ca9ff2188b539c36f30ffa2be | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/286d67d3f74808a60a78d3ebf1a5fb57 | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/31b5ffea3daddc69dd01a1f3d6cf63c5 | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/35ba0eaec5a4f5ed12ca16fabeae451d | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/370dd5af19f8364907b6e2c41f45dbbf | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/3b89dd103490708d19a95adcae52210e | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/3cd68ccdb8938e3711da2e8831b85493 | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/3f78af31cca60105799838a1a7a59fbd | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/4403c6117ec30c859bc95d70ce4a71d3 | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/4e85bc9ebe07e0340c9c4fc2f6c38908 | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/56c8d80832e37783f12c05db7c8849e2 | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/605ed7926cf39a2ad5ec2d1f9d391d3d | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/61ca7e64b7d605716c57706cef640b9a | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/6e435534bd35da5fef04168860a9b8fa | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/778ffc9fe8773a878e9c30a6304784de | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/78c625386b4d0690b421eb0fc78f7b9c | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/871378c6eab492a3e689a9385dc45a12 | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/adec7d6f310bc577f05e8fe06a5daccf | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/aff2c65b39a296d4f7e96d0f58169170 | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/b06871f281fee6b241d60582ae9369b9 | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/b49ae8ab2dbccb02c4d11caaacf09eab | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/b4eb097d35f44ed943676fd56f6bdc51 | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/c27bbd975ff995387ec0bc178544f16d | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/c3273c9e5321f20d1e42c2efae2578c4 | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/c79c3606a1cf168006ad3979763c7e0c | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/ca4b48e04dc1ce10bfbddb262c8b835f | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/d2285965fe34b05465047401b8595dd0 | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/d84e297c3b3e49a614248143d53e40ca | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/d8e7601e3df962f83c62371ac14964d8 | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/assets/e20945d7c929279ef7a6f1db184a4470 | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/dist/metadata.json | ?? | Pre-existing; retained | Pre-existing generated mobile artifacts; retained. |
| mobile/package-lock.json | M | This audit | Dependency/security updates and lockfile (this audit); existing dependency changes retained. |
| mobile/package.json | M | This audit | Dependency/security updates and lockfile (this audit); existing dependency changes retained. |
| mobile/src/api/client.js | M | This audit | Account-scoped queued work, expired sessions, pinned token and server errors. |
| mobile/src/api/tokenStore.js | ?? | Pre-existing; retained | SecureStore native token storage and legacy token migration. |
| mobile/src/components/Skeleton.js | ?? | Pre-existing; retained | Reusable, focus-aware and reduced-motion skeleton. |
| mobile/src/context/AuthContext.js | M | This audit | Secure token integration and expired-session reset. |
| mobile/src/navigation/RootNavigator.js | M | This audit | Safe-area-aware bottom-tab height. |
| mobile/src/screens/HistoryScreen.js | M | This audit | Loading/retry, debounced server search, pagination and bounded list rendering. |
| mobile/src/screens/HomeScreen.js | M | This audit | Recent-scan loading skeleton and retry. |
| mobile/src/screens/ProfileScreen.js | M | This audit | Accurate sync/export wording. |
| mobile/src/screens/ResultScreen.js | M | This audit | Single-page preview, AI skeleton, reliable draft recovery/retry, text selection from Visual, token access and shared-file cleanup. |
| mobile/src/screens/ScanScreen.js | M | Pre-existing; retained | Earlier document-import/branding work already present; retained. |
| mobile/src/screens/WorkspaceScreen.js | M | This audit | Statistics skeleton, retry and truthful refresh status. |
| mobile/src/services/draftSaver.mjs | ?? | This audit | Serialized draft journal and acknowledged-field tracking prevent lost edits during overlapping saves. |
| mobile/src/services/ocr/ocrService.native.js | M | Pre-existing; retained | Earlier document-import/branding work already present; retained. |
| mobile/test/draftSaver.test.mjs | ?? | This audit | Four regression tests for overlapping requests, failure/recovery and delayed storage. |
| render.yaml | M | This audit | Explicit production CORS and trusted proxy configuration. |
| web/dist/assets/index-BL6sjFPY.css | D | This audit | Generated web production output; obsolete hashed assets removed. |
| web/dist/assets/index-BYbKNtFG.css | ?? | This audit | Generated web production output; obsolete hashed assets removed. |
| web/dist/assets/index-CGyk58Bw.js | D | This audit | Generated web production output; obsolete hashed assets removed. |
| web/dist/assets/index-C4jwr3AH.js | ?? | This audit | Generated web production output; obsolete hashed assets removed. |
| web/dist/index.html | M | This audit | Generated web production output; obsolete hashed assets removed. |
| web/index.html | M | This audit | Normalize line endings so generated HTML passes whitespace validation. |
| web/package-lock.json | M | This audit | Dependency/security updates and lockfile (this audit); existing dependency changes retained. |
| web/package.json | M | This audit | Dependency/security updates and lockfile (this audit); existing dependency changes retained. |
| web/playwright.config.js | ?? | This audit | Regression fixture or automated verification. |
| web/src/main.jsx | M | This audit | Paged preview, saved-edit tracking, loading/error/retry, paged history and payment/support feedback. |
| web/src/styles/app.css | M | This audit | Skeleton tokens, focus/press/reduced-motion states and responsive layout refinements. |
| web/test/mobile.spec.js | ?? | This audit | Regression fixture or automated verification. |
| web/test/workspace.spec.js | ?? | This audit | Regression fixture or automated verification. |
| mobile/android/app/src/main/res/drawable-hdpi/splashscreen_logo.png | M | This audit | Synchronize white-background Android launcher and splash branding. |
| mobile/android/app/src/main/res/drawable-mdpi/splashscreen_logo.png | M | This audit | Synchronize white-background Android launcher and splash branding. |
| mobile/android/app/src/main/res/drawable-xhdpi/splashscreen_logo.png | M | This audit | Synchronize white-background Android launcher and splash branding. |
| mobile/android/app/src/main/res/drawable-xxhdpi/splashscreen_logo.png | M | This audit | Synchronize white-background Android launcher and splash branding. |
| mobile/android/app/src/main/res/drawable-xxxhdpi/splashscreen_logo.png | M | This audit | Synchronize white-background Android launcher and splash branding. |
| mobile/android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml | M | This audit | Synchronize white-background Android launcher and splash branding. |
| mobile/android/app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml | M | This audit | Synchronize white-background Android launcher and splash branding. |
| mobile/android/app/src/main/res/mipmap-hdpi/ic_launcher.webp | M | This audit | Synchronize white-background Android launcher and splash branding. |
| mobile/android/app/src/main/res/mipmap-hdpi/ic_launcher_foreground.webp | M | This audit | Synchronize white-background Android launcher and splash branding. |
| mobile/android/app/src/main/res/mipmap-hdpi/ic_launcher_round.webp | M | This audit | Synchronize white-background Android launcher and splash branding. |
| mobile/android/app/src/main/res/mipmap-mdpi/ic_launcher.webp | M | This audit | Synchronize white-background Android launcher and splash branding. |
| mobile/android/app/src/main/res/mipmap-mdpi/ic_launcher_foreground.webp | M | This audit | Synchronize white-background Android launcher and splash branding. |
| mobile/android/app/src/main/res/mipmap-mdpi/ic_launcher_round.webp | M | This audit | Synchronize white-background Android launcher and splash branding. |
| mobile/android/app/src/main/res/mipmap-xhdpi/ic_launcher.webp | M | This audit | Synchronize white-background Android launcher and splash branding. |
| mobile/android/app/src/main/res/mipmap-xhdpi/ic_launcher_foreground.webp | M | This audit | Synchronize white-background Android launcher and splash branding. |
| mobile/android/app/src/main/res/mipmap-xhdpi/ic_launcher_round.webp | M | This audit | Synchronize white-background Android launcher and splash branding. |
| mobile/android/app/src/main/res/mipmap-xxhdpi/ic_launcher.webp | M | This audit | Synchronize white-background Android launcher and splash branding. |
| mobile/android/app/src/main/res/mipmap-xxhdpi/ic_launcher_foreground.webp | M | This audit | Synchronize white-background Android launcher and splash branding. |
| mobile/android/app/src/main/res/mipmap-xxhdpi/ic_launcher_round.webp | M | This audit | Synchronize white-background Android launcher and splash branding. |
| mobile/android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.webp | M | This audit | Synchronize white-background Android launcher and splash branding. |
| mobile/android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_foreground.webp | M | This audit | Synchronize white-background Android launcher and splash branding. |
| mobile/android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_round.webp | M | This audit | Synchronize white-background Android launcher and splash branding. |
| mobile/android/app/src/main/res/values/colors.xml | M | This audit | Synchronize white-background Android launcher and splash branding. |
| mobile/scripts/sync-android-branding.cjs | ?? | This audit | Synchronize white-background Android launcher and splash branding. |
