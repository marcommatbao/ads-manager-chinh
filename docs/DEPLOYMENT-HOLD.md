# Deployment hold — current completion request

User authorization remains: finish all R, verify, then deploy existing canonical app. This is not a cancellation and does not require repeated approval. It does not authorize false completion or selecting a real paid Ads campaign as a test target.

Main has not deployed, restarted, changed app environment, volume, access restrictions or Ads state. Coolify read-only metadata was used to confirm existing healthy app/source/domain/TTL, not infer runtime mount or test account.

Before deploy, remaining local code and runtime gates in COMPLETION-GATES.md must be resolved. In particular, R4 runtime attestor intentionally returns null; a policy enabled boolean cannot attest test-account identity, shared durable authority or adapter semantics. Fixture assertions do not substitute for staging proof. User selected project staging; exact configured account/campaign still must be resolved/verified before writes.

No release commit/push until final file ownership/diff review, tests/build/browser/security, backup/source rollback and canonical target evidence. Do not stage credential files/settings.local.json/unrelated preexisting work blindly, and never use git add -A. Do not create a second beta to avoid a gate.
