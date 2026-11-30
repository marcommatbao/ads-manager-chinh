# Limited pilot scope — user authorization 2026-11-28

Source: user provided Google/Meta URLs and explicitly selected **Cho phép pilot giới hạn** in clarification. This authorizes the bounded changes below, not broad automation or bypassing execution gates.

## Exact targets and bounds

- Google company MBC, customer `2190685994`, campaign `24313955251`, ad group `199403500023`, reference ad `826652768597`: add and remove **at most one test keyword**. No budget/targeting/other entity changes. Earlier declared OAuth probe on the separate Coolify configuration returned401; it does not establish the current Vibe Host credential state. User subsequently supplied successful Vibe ADS connector campaign read (see below); ad-group/Planner/write access remain unverified.
- Meta account `4109242709312785`, campaign `120252872171050736`, ad set `120252872171060736`, reference ad `120252872171070736`: pause then restore ACTIVE only this ad set, subject to current state/last-active/policy/claim/runtime checks. No budget/targeting/other entity changes.

## Corrected identity and read evidence

Main initially misread Meta account screenshot as `410924709312785`; this was wrong. Correct URL and API ID is `4109242709312785`, which matches declared app configuration. Previous mismatch claim is withdrawn.

Bounded Meta GET verified ad belongs to exact account/campaign/adset. Campaign/ad ACTIVE/effective ACTIVE. Target adset ACTIVE/effective ACTIVE and parent/account match. Campaign sibling GET returned 2 rows, no next page, 1 other ACTIVE/effective ACTIVE adset. These are read-time observations, not atomic future safeguards or a test-account claim.

## Execution status

No provider writes performed **by this Claude Code session**. User subsequently reported successful pause/undo through the deployed ADS connector; see outcome below. Existing new runtime attestors remain null and Meta conditional submit adapter refuses; neither user authorization nor this legacy connector pilot attests the new R4 implementation. Do not repeat the completed pause as a shortcut. Runtime mount/shared-authority/adapter contract qualification and Google auth remain release gates. These are real active campaigns; do not label them sandbox because app is staging.

No tokens, secrets or raw provider payloads retained here. Credentials used server-side only for bounded reads. Re-read state immediately before any subsequently qualified pilot, preserve exact restore state, audit outcomes/uncertainty and never blindly retry.

## Google Vibe Host read evidence — 2026-11-30

User supplied screenshot/output from ADS connector `get_entity_state` at reported10:49 VN: platform google/company MBC, campaign `24313955251`, actual customer `2190685994`, parent null, status numeric2 (ENABLED in installed SDK), currency VND, source `google_ads_exact_query`. Tool reportedly performed read only, no proposals/mutations. This is USER-SUPPLIED LIVE CONNECTOR EVIDENCE, not an independent API call from this session; it verifies successful campaign reading on the intended Vibe Host at that time. Do not continue diagnosing that host as invalid_client based on earlier separate Coolify bootstrap probe. Do not replace credentials unnecessarily.

Remaining: Planner targeting/metrics, session save/export and runtime execution qualification. Existing MCP positive-keyword-add tool is not present; never substitute `propose_negative_keywords` for a positive-keyword pilot. No new Google mutation authorized beyond previously scoped one addition/removal; no mutation has been evidenced here.

User subsequently supplied connector read at10:52:51 VN30/11: Google adgroup `199403500023`, account `2190685994`, campaign/direct parent `24313955251`, status2/ENABLED, currencyVND/source google_ads_exact_query; explicit parent matched. Separate readiness10:52:50: writesEnabled true, keyMode write, super_admin, MBC+MBI, edit/budget true, daily20/used0/remaining20, eligibleNow true. Treat as user-supplied live read evidence, not provider write authorization or a new R4 attestation. Account/campaign/adgroup binding now observed via intended connector; no further ID-only probes needed unless state changes. Do not infer zero audited writes means no other external writers.

## Meta pilot outcome — reported execution / independently observed final state

User supplied results from the Claude conversation using ADS connector at `adscommand-chinh.vibe.tinhgon.xyz`. These are **USER-REPORTED**, not change-log records retrieved by this session:

- Initial ACTIVE at 13:54 VN; pause PAUSED at 13:55:12; undo restored ACTIVE at 13:56:15; subsequent dry-run at 13:57 observed ACTIVE. Calendar date/time of the remote actions is not independently established from timestamps without date.
- Pause proposal `prop_tuw6UtW3PQL0`; pause change `dm:dm_mx022pdo_001`, reportedly marked undoneAt 13:56:15; undo change `dm:dm_mx0241nc_002`, proposal `prop_LPRFdZPscXHY`.
- One reported Meta #613 throttling error during a read/dry-run enable check; no reported write from that rejected check. User reports waiting 35 seconds before undo. Do not adopt 35 seconds as a universal rate-limit rule.
- Reported no budget/targeting/other-entity changes; not independently diffed here. Two unused proposals reportedly left to expire; their current expiry/status not independently fetched.

**API-OBSERVED after receiving report:** main made one bounded GET of exact adset. Returned ID `120252872171060736`, account `4109242709312785`, campaign `120252872171050736`, `status: ACTIVE`, `effective_status: ACTIVE`. This independently confirms final restoration state and account/parent binding at read time; it does not prove the intermediate PAUSED state, timestamps, full mutation history, unchanged other fields or exact code revision of the connector.

Conclusion: reported deployed MCP pause/undo path worked; final active state verified. No additional pause required. This does not certify newly added SQLite/R4 adapter/runtime-attestation path, does not establish Google write readiness, and does not remove release gates. Record the limited pilot as completed on the deployed connector, not full R4 completion.
