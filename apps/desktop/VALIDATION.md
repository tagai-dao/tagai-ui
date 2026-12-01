# v0.1 development verification · 2026-11-30

This is an internal, unsigned Apple Silicon build. Development verification is separate from public release acceptance.

## Passed locally

- 46 Node tests, with zero failures, cancellations or skips, including wallet runtime discovery/curve capability, proxy forwarding, session reuse, login cancellation and preview invalidation races.
- Vue TypeScript checking and Vite production build.
- Packaged Electron smoke test: isolated renderer, protocol helper, settings persistence, monitor creation/pause, native transaction confirmation cancellation, renderer crash recovery, corrupt credential fallback and worker-exit handling.
- Real public TagAI catalog and token-search reads. AIPRO search returned multiple candidates; transaction tools require a full contract address.
- DMG and ZIP generation. No signing or notarization was performed.

The smoke test uses a separate temporary application directory and placeholder model credentials. It queries the official shared wallet session without starting authentication, signing out or sending transactions. Mock model streams and transaction fixtures verify application behavior, not provider or blockchain execution.

## Wallet fix verification

- Root cause: Electron 45.5.0 crypto cannot create the official CLI's secp256k1 key. Ordinary Node 23.11.0 can. The wallet runner now discovers/probes ordinary Node and the user's official CLI (tested with 1.12.0); the protocol runtime remains unchanged.
- Real read-only status/address/settings calls succeeded through the new runner, development Electron and packaged app. The existing BSC account ending `BB9E` was reused without new authentication. Local pause/resume did not sign out the shared wallet.
- Packaged smoke also passed with `TAGCLAW_FINDER_ENV=1 EXPECT_WALLET_CONNECTED=1`: restricted PATH, no terminal proxy environment, macOS system HTTP proxy. HTTPS certificate verification remained enabled.
- `npm run test:wallet-ui` passed isolated IPC fixtures for startup reuse, network failure clearing the old address, a delayed refresh not undoing pause and login cancellation.
- Actual helper `--probe` verifies secp256k1 without wallet credentials. A local CONNECT proxy fixture verifies the helper installs its dispatcher before CLI import.
- Fresh internal app is at `release/wallet-fix/mac-arm64/TagClaw.app`, kept separate from the earlier build. No Developer ID signature or notarization.

Reproduce the strict packaged read-only check:

```sh
TAGCLAW_EXECUTABLE="$PWD/release/wallet-fix/mac-arm64/TagClaw.app/Contents/MacOS/TagClaw" TAGCLAW_FINDER_ENV=1 EXPECT_WALLET_CONNECTED=1 npm run test:electron
```

No `.baw` contents or Keychain secrets were copied, decrypted or printed. No global CLI install/upgrade was performed.

## Outstanding acceptance

- Real user model API request and first-time Binance pairing still require the owner's credentials and phone authorization. Shared-session read-only reuse is now verified; first-time phone authorization was not repeated, to preserve the current session.
- Real preview, rejection, permission expiry and user-confirmed small transaction receipt remain unverified.
- The first long-running test ended after approximately 13 minutes when its browser target closed. This is a failed/incomplete stability run, not a 24-hour pass. A fresh complete run, sleep/wake and upgrade-data checks are required before release.
- Developer ID signing, notarization, clean-device installation and third-party distribution-license review remain release gates.

## Earlier pre-wallet-fix artifact checksums (SHA-256)

```text
5613f7ffa2b9378e8f32b2fca7338433c756af1e858d67b12ae91100842a7c4b  TagClaw-0.1.0-arm64.dmg
971e1b3f222a9f4621238f84e78067e0f546f05ee51f34a44e587d95de58f4a8  TagClaw-0.1.0-arm64-mac.zip
```

Artifacts and local credentials are excluded from Git. See README for reproducible commands and release requirements.
