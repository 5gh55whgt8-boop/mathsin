# MathLens production audit — 2026-11-14

Baseline inspected before implementation: Express 5/Mongoose backend, React/Vite web, Expo/React Native mobile; Gemini OCR, GridFS visual storage, PDFKit/MathJax export, LibreOffice document conversion, Razorpay checkout. Existing local changes from document preservation are retained.

## Findings recorded before fixes

| Severity | Confirmed finding | Cause |
|---|---|---|
| P0 | Production can use a known default JWT signing secret | Missing production configuration validation; unrelated sibling application's environment loaded |
| P1 | PDF/Word/solution exports corrupt math; DOCX omits diagrams | Regex command stripping, separate inconsistent export paths, no image writer in Word export |
| P1 | Trial/scan limits can be bypassed | Entitlement helper is not called by processing routes |
| P1 | Payment verification can record paid without granting access; no webhook recovery | Non-idempotent writes, no captured-payment validation or signed webhook handler |
| P1 | Known dependency advisories | Baseline backend audit: 10 advisories including critical proxy-addr and high mongoose/multer/body-parser |
| P1 | Login/OTP/processing endpoints lack route rate limits; processing memory can multiply | No request admission control outside provider concurrency limiter |
| P2 | Search accepts arbitrary regular expressions and invalid pagination | Missing query validation |
| P2 | All visual pages fetched and mounted at once | Preview components eagerly request all page images |
| P2 | Initial loading resembles empty data; failed requests lack retries | Inconsistent asynchronous view states |
| P2 | Admin trial counts use only the latest 200 users | Counts derived from display list instead of database queries |
| P2 | Production CORS and logging need boundaries | Open CORS; full error objects/provider response logging |
| P3 | Export formatting and waiting states duplicated | No shared export AST or skeleton components |

Baseline backend tests: 42 passed, 1 skipped (LibreOffice absent). Existing web and Android JS builds previously passed. Native APK/device testing and live deployment remain separate release gates. This document will be updated with implementation and verification evidence.

## Completed implementation

See [PRODUCTION_READINESS_REPORT.md](PRODUCTION_READINESS_REPORT.md) for resolution status, 53 passing backend tests, 5 passing browser tests, live PDF/DOCX OCR evidence, builds, remaining release gates and deployment steps. Status: READY FOR STAGING TESTING. Exact paths: [PRODUCTION_CHANGED_FILES.md](PRODUCTION_CHANGED_FILES.md).
