# Bundled TagClaw protocol source

Snapshot of the workspace-installed `tagclaw-onchain` SKILL, manifest/package version **2.5.0**, imported 2026-11-30. Only `scripts/`, `references/`, `SKILL.md`, and `manifest.json` are included; no wallet data, node_modules, credentials, local plans, or user configuration are copied.

The protocol source is preserved without modification. The desktop adapter invokes the allowlisted commands through JSON stdin. Wallet readiness injects the bundled Binance CLI runner into `walletCheck` instead of relying on a globally installed `baw`. The desktop uses ethers 6.17.0 for patched dependencies; verify the snapshot and protocol tests when upgrading.

This is TagAI protocol source from the existing workspace, not an independently audited third-party SDK. Review deployment and SKILL changes as code. Do not download or execute a new SKILL version automatically at runtime.
