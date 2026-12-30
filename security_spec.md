# Security Specification — Gestão de Extras

## 1. Data Invariants
1. All operational catalogs (`unidades`, `equipes`, `postos`, `criteriosPrioridade`, `servidores`, `intersticios`, `vagas`, `alocacoes`, `historicoAjustes`) can only be created, updated, or deleted by verified admins (`isAdmin()`).
2. Server PII (`email`, `telefone`) is strictly isolated in `servidoresContato/{servidorId}` and is readable and writable exclusively by `isAdmin()`.
3. Candidates (verified Google-authenticated users) can only list active catalogs (`ativo == true` / `status == 'ativo'`), non-creation `intersticios`, active `vagas`, and published `alocacoes`.
4. Candidates can only create/update/delete their own `inscricoes` (`uid == request.auth.uid`) referencing an existing `intersticioId` and `vagaId`, and cannot spoof another user's `uid` or modify immutable fields (`intersticioId`, `vagaId`, `servidorId`, `uid`, `createdAt`).
5. All document IDs are validated via `isValidId()` (`^[a-zA-Z0-9_\-]+$`, max 128 chars), all strings enforce explicit `.size()` upper bounds, and all `createdAt` / `updatedAt` timestamps must match `request.time`.

## 2. Dirty Dozen Adversarial Payloads
1. Unauthenticated read of `servidoresContato/srv_1` -> `PERMISSION_DENIED`.
2. Verified non-admin user attempts `get` or `list` on `servidoresContato` -> `PERMISSION_DENIED`.
3. Verified non-admin user attempts to create an `admins/{uid}` document to escalate privileges -> `PERMISSION_DENIED`.
4. Unverified token (`email_verified: false`) matching admin email attempts write -> `PERMISSION_DENIED`.
5. Candidate creates `inscricao` with `uid: "other_user_uid"` -> `PERMISSION_DENIED`.
6. Candidate creates `inscricao` with a ghost field `isApproved: true` -> `PERMISSION_DENIED`.
7. Candidate updates `inscricao` attempting to alter `vagaId` or `servidorId` -> `PERMISSION_DENIED`.
8. Candidate creates `inscricao` pointing to non-existent `intersticioId` or `vagaId` -> `PERMISSION_DENIED`.
9. Non-admin attempts to create or update `alocacoes` -> `PERMISSION_DENIED`.
10. Non-admin attempts to list `intersticios` in status `criacao` -> `PERMISSION_DENIED`.
11. Admin or user attempts to write a 10KB string into `unidade.sigla` or an invalid path ID `../bad` -> `PERMISSION_DENIED`.
12. Write payload with client-spoofed `createdAt` not equal to `request.time` -> `PERMISSION_DENIED`.
