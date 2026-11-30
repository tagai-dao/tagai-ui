# v0.1 development verification · 2026-11-30

This is an internal, unsigned Apple Silicon build. Development verification is separate from public release acceptance.

## Passed locally

- 35 Node tests, with zero failures, cancellations or skips.
- Vue TypeScript checking and Vite production build.
- Packaged Electron smoke test: isolated renderer, protocol helper, settings persistence, monitor creation/pause, native transaction confirmation cancellation, renderer crash recovery, corrupt credential fallback and worker-exit handling.
- Real public TagAI catalog and token-search reads. AIPRO search returned multiple candidates; transaction tools require a full contract address.
- DMG and ZIP generation. No signing or notarization was performed.

The smoke test uses a separate temporary user directory and placeholder model credentials. It does not connect a wallet or send transactions. Mock model streams and transaction fixtures verify application behavior, not provider or blockchain execution.

## Outstanding acceptance

- Real user model API request and Binance pairing require the owner's credentials and phone authorization. The packaged wallet status probe returned `Connect Timeout Error`; only its explicit error handling was verified.
- Real preview, rejection, permission expiry and user-confirmed small transaction receipt remain unverified.
- The first long-running test ended after approximately 13 minutes when its browser target closed. This is a failed/incomplete stability run, not a 24-hour pass. A fresh complete run, sleep/wake and upgrade-data checks are required before release.
- Developer ID signing, notarization, clean-device installation and third-party distribution-license review remain release gates.

## Local artifact checksums (SHA-256)

```text
5613f7ffa2b9378e8f32b2fca7338433c756af1e858d67b12ae91100842a7c4b  TagClaw-0.1.0-arm64.dmg
971e1b3f222a9f4621238f84e78067e0f546f05ee51f34a44e587d95de58f4a8  TagClaw-0.1.0-arm64-mac.zip
```

Artifacts and local credentials are excluded from Git. See README for reproducible commands and release requirements.
