# Architecture decision records

New records use `YY-MM-DD-RRR` IDs (date plus three random digits).
Existing four-digit IDs are preserved. Proposals remain Proposed until the
owner accepts them; an implementation records acceptance after owner merge.

The index is printed from the ADR files, never kept in a file:
`repocheck adr` (`go tool repocheck adr` in a Go repo) prints every ADR's ID,
title and status, and `repocheck adr -status proposed` only those whose
status starts so. Never add an index table or a list of ADRs here: every
ADR pull request would add a line to it, and each one merged would leave
every other open one conflicting.
