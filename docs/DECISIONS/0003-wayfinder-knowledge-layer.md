# 0003. Portable `.wayfinder/memory/` Knowledge Layer

- **Status**: Accepted

## Context

Long-lived architectural invariants and cross-file contracts are easy to lose between contributors, code reviews, and refactors, while derived search indexes and lock files are machine-local artifacts that create noisy diffs when committed.

## Decision

1. Store concise, file-anchored architecture notes as plain Markdown under `.wayfinder/memory/*.md` and track them in git alongside the code they describe.
2. Gitignore derived local index and runtime lock files in `.gitignore`:
   - `.wayfinder/index.db*`
   - `.wayfinder/write.lock`
3. Keep every tracked note strictly safe for a public repository: no secrets, tokens, credentials, real emails, IP addresses, server or developer filesystem paths, internal operational logs, or private repository references.
4. Pair portable memory notes with authoritative documentation under `docs/` (`DESIGN_SYSTEM.md`, `DECISIONS/*.md`, and sibling engineering docs) rather than duplicating long reference prose.

## Consequences

- Fresh clones get structured, diff-friendly architecture context without binary database blobs or lock-file conflicts.
- Local SQLite index files can be rebuilt freely without dirtying git status.
- Notes remain concise pointers anchored to real repository files, reducing drift and keeping the public repository free of private operational data.
