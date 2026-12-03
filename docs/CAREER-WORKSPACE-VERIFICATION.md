# Career workspace verification

Run the fast Word and JD tests with `npm run test:career`. They are included in `npm test`.

Run the offline workspace regression with `npm run test:career:e2e`. It needs Python 3, Python Playwright with Chromium installed, and Poppler's `pdftotext` on PATH. Set `CAREER_CHROMIUM` to an existing Chromium executable when using a system browser.

The test bundles and opens a clean `Career-Ops.html` with no personal seed data, imports the synthetic Word fixture using the file picker, checks paragraph provenance, edits and confirms two evidence entries, then generates distinct CVs and interview questions for two role descriptions. It marks the first version submitted, updates the underlying evidence, and closes the browser. It then reopens the same file and browser profile, confirms the edit persisted, and checks that the submitted version is still locked and prints the same content. Chromium renders the real print document to two PDFs and their extracted layout text is compared.

This verifies the browser-based offline workspace. It does not exercise the macOS Electron shell, native print dialog, or any Gemini/remote model connection.
