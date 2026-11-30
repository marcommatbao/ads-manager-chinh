Google Ads credential configuration is managed by the existing admin-only settings and OAuth routes. Meta and other providers retain their env-first policy.

When `data/google-settings.json` is absent, Google uses bootstrap environment values. The first admin save snapshots the retained Google bootstrap fields into the encrypted file, merges the submitted changes, then updates runtime credentials only after atomic replacement succeeds. Future updates and restarts use that file exclusively. Keep the persistent data directory and the same `DATA_ENCRYPTION_KEY` across restarts.

Existing Google files, including legacy field aliases and plaintext string fields, are already authoritative. Missing fields in those files do **not** inherit env values. Administrators must supply missing fields through settings; the next save encrypts legacy secret strings. Company maps and dynamic environment suffixes remain supported. Explicit company-map updates also update matching legacy MBC/MBI fields.

Unreadable, malformed, invalid or undecryptable saved configuration blocks Google credential use; bootstrap env is not a recovery fallback. Failed saves preserve previous storage/runtime values and report failure. Restore the correct storage/key through the operational recovery process; do not delete the file to conceal errors. Settings display saved/effective provenance separately from authentication, which saving does not test. OAuth persists the client pair actually used for token exchange alongside the refresh token.

Verification uses temporary synthetic storage and mocked provider calls. No live provider authentication, deployment, or restart of the deployed application was performed. Main must verify persistent storage/key configuration on Vibe Host; access is currently unavailable.
