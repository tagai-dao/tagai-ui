# Bundled TagClaw protocol source

Snapshot of the workspace-installed `tagclaw-onchain` SKILL, manifest/package version **2.5.0**, imported 2026-11-30. Only `scripts/`, `references/`, `SKILL.md`, and `manifest.json` are included; no wallet data, node_modules, credentials, local plans, or user configuration are copied.

Desktop-specific patch: the CLI provider sets `batchMaxCount: 1` so JSON-RPC arrays cannot replace Multicall. Contract read batches still use the original pinned-block Snapshot. The desktop adapter invokes allowlisted commands through JSON stdin and routes HTTP / RPC through its proxy-aware entry point. Wallet readiness injects the shared Binance CLI runner into `walletCheck`. The desktop uses ethers 6.17.0; verify protocol tests when upgrading.

This is TagAI protocol source from the existing workspace, not an independently audited third-party SDK. Review deployment and SKILL changes as code. Do not download or execute a new SKILL version automatically at runtime.

The wallet-check adapter also normalizes ISO-8601, seconds and milliseconds expiry timestamps from the official CLI. Missing, invalid and expired values still block operations; this fixes valid ISO Developer Mode expiry values being incorrectly rejected.

A read-only `transaction-details` command supports exact hash reconciliation through the same proxy-aware process. It verifies BSC chain ID and returns transaction identity and block time; it does not sign or broadcast.
