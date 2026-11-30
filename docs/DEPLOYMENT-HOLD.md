# Deployment decision — updated 2026-11-30

The earlier user condition “finish all R then deploy” was explicitly superseded by the user's direct request **“tiến hành deploy luôn cho tôi đi, rồi kiểm tra lại nguyên nhân”**. Main is authorized to deploy tested commit `6b11539` to the existing canonical Coolify app while keeping incomplete execution features fail-closed. This does not declare all R complete, enable Ads writes or waive data/access protection.

## Current rollout

- Approved GitHub main fast-forwarded from `ce1f330` to `6b11539`; no force push.
- Existing application `s4ys4p3oy0byc8x99k68hsgk`, URL `https://ads-manager.mk.dev.matbao.ai`.
- Deployment `v3lljpw0of5cmuaospiznzdy` queued and source commit confirmed; terminal acceptance is recorded separately after control-plane verification.
- Preserve existing volume `/app/data`, environment/encryption keys, internal IP restrictions, staging owner and autostop12h. No new beta or provider mutations.
- External workspace HTTP currently returns403 from the existing access boundary; do not remove/relax it to make verification pass.

## Gates still applying to execution, not preventing this authorized code rollout

New Google/Meta R4 runtime attestors remain null. A policy enabled boolean or legacy MCP pilot cannot attest new authority/storage/adapter qualification. Google declared bootstrap OAuth previously returned `invalid_client`; saved admin configuration must be investigated without overwriting valid credentials. Recovery uncertainty cannot be cleared by PID/deadline/client flag. See COMPLETION-GATES.md for explicit unaccepted capabilities.

No broad stage/add of runtime data, secrets or worktrees. Deploy failure requires bounded sanitized logs, preserve volumes/configuration and verify actual rollback health; never claim queued=finished or health=provider-connected.
