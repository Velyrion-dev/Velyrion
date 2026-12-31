# Velyrion — Remaining Roadmap & Backlog (P0 · P1 · P2 · P3 · Other)

**Last Updated:** 2026-12-31  
**Production Commit (`main`):** `13ba6ac`  
**Hosting Profile:** \$0/mo Free Tier (Vercel + Render Singapore + Neon PostgreSQL Singapore `old-lab-65922814`)  
**CI Status:** **15/15 checks green** (`Backend Check`, `Backend Check (PostgreSQL 16)`, `Frontend Build`, `Playwright E2E`, blocking `Security Audit [bandit + pip-audit + npm audit]`, `SDK Check`, `Enforce Strict Promotion Order`, `Vercel`)  
**Security Scan Baseline:** `pip-audit` 0 CVEs · `bandit -ll` 0 Medium/High · `npm audit --omit=dev --audit-level=high` 0 vulnerabilities

> This document tracks **everything remaining** across P0, P1, P2, P3, and general engineering/operations maintenance so work can be resumed cleanly later without duplicating completed items.  
> For AI/inference-layer security boundaries (semantic/multi-turn attacks, GPU/KV-cache/TEE), see [VELYRION_Security_Boundaries_Roadmap.md](./VELYRION_Security_Boundaries_Roadmap.md).

---

## Quick Status Summary

| Phase | Code Status | Live Status | Remaining Items |
| :--- | :--- | :--- | :--- |
| **P0** — Core Controls & Lockdown | Complete | Live (`7581bae`+) | Optional account/data hygiene decisions only |
| **P1** — Hardening, Auth & CI | Complete | Live (`c28a650`+) | Optional external env toggles (`SMTP`, `REQUIRE_EMAIL_VERIFIED`, `REDIS_URL`) |
| **P2** — Design System, Billing, Obs & Security CI | Core complete | Live (`f5eaf31` / `13ba6ac`) | 791 inline styles in secondary/Labs/marketing pages, external `STRIPE_*` & `ALERT_WEBHOOK_URL` keys, expanded E2E |
| **P3** — Enterprise & Paid HA Scale | Not started | — | Paid infra, SSO/SCIM, impersonation, queue, cold storage, semantic/TEE guards, pentest, SOC 2 |
| **Other** — Maintenance & Cleanup | Ongoing | — | Deprecation warnings, doc updates, manual UAT checks (Dependabot configured for `dev` with grouping & major ignores) |

---

## P0 — Core Platform Controls & Plan Lockdown

### Completed & Live (do not redo)
- Closed free-plan self-upgrade (`PUT /api/org` rejects `plan`/`max_agents`/`max_members` with `403`).
- `User` and `Organization` suspension (`is_suspended`, `suspended_at`, `suspended_reason`) and org soft-delete (`deleted_at`, `deleted_by`) + immutable `PlatformAuditLog`.
- Enforcement across REST, manual JWT decode sites, `vlr_sk_` API keys, and WebSocket `/ws/events`.
- `/admin` lifecycle controls (suspend/reactivate, force logout, revoke all/single sessions & API keys, assign/remove org members, archive/restore/purge orgs, search/filters, custom reason modal, expandable drawers, Admin vs Tenant audit tabs).
- Mid-session full-screen **Account / Organization Suspended** gate.
- Focused sidebar (**Core Platform** + collapsed **Beta & Labs** drawer); honest `/copilot` naming (`Rule-Based Beta`).

### Remaining (Optional Decisions / Manual Checks)
- [ ] **Decide on orphan prod account `sidrshastri@gmail.com`** (`role: VIEWER`, `active_org_id: None`): intentionally left untouched. Decide later whether to assign to an organization, leave as-is for onboarding-banner testing, or delete via `/admin`.
- [ ] **Review demo/sample agents in prod:** ensure any customer-facing demo accounts use realistic/non-misleading data before external pilots (note: fake `$125,000 treasury wire` was already removed earlier).
- [ ] **Verify RBAC end-to-end manually with a non-admin Viewer & Operator account** in production (confirm Viewer cannot see keys or mutate policies/agents, suspended org user sees the suspended screen immediately).

---

## P1 — Security Hardening, Auth & Real PostgreSQL CI

### Completed & Live (do not redo)
- Alembic migrations (`0001_baseline_schema` → `0002_p1_columns` → `0003_p2_billing`), verified against SQLite and real PostgreSQL 16 in CI.
- Event `idempotency_key` + `pg_advisory_xact_lock` (Postgres) / per-org `asyncio.Lock` (SQLite) for linear SHA-256 audit hash chain.
- Least-privilege scoped & expiring API keys (`*`, `events:write`, `agents:read`, `mcp:invoke`, `approvals:read`, `expires_in_days` 1–365).
- Email verification flow (`/send-verification`, `/verify-email`, async signup email, reminder banner).
- Pure-Python RFC 6238 MFA/TOTP (Fernet-encrypted secret at rest, 8 SHA-256 hashed single-use backup codes, 2-step login, `/settings?tab=security`).
- First-party `HttpOnly; SameSite=Lax; Secure` cookies (`velyrion_access`, `velyrion_refresh`) + double-submit CSRF (`velyrion_csrf` / `X-CSRF-Token`) via Next.js `/backend-api/:path*` same-origin rewrite + 60s `GET /api/auth/ws-token` tickets (no raw JWTs in `localStorage`).
- Pluggable Redis/memory `RateLimiter` with strict auth route limits + right-most trusted-proxy IP resolution (`TRUSTED_PROXY_COUNT`) + optional Redis Pub/Sub hook in `ws_manager.py`.
- PostgreSQL 16 CI service-container job (`DB_NULL_POOL=1`).
- Also fixed `GET /api/agents/{id}` undefined `_resolve_agent_viewer` bug and narrowed JWT error catching in `events.py`.

### Remaining (Configuration / Optional Hardening)
- [ ] **Configure production SMTP credentials** (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `FRONTEND_URL`) and test real email delivery for:
  - Signup verification email (`/verify-email`)
  - Forgot-password reset email (15-min TTL)
  - Org invitation emails (`/accept-invite`)
  - Violation/HITL email alerts
- [ ] **Enable strict email verification gate (optional):** set `REQUIRE_EMAIL_VERIFIED=true` once SMTP is confirmed working reliably so unverified signups cannot operate sensitive endpoints.
- [ ] **Set `TRUSTED_PROXY_COUNT` explicitly on Render** (verify exact proxy hop count behind Cloudflare + Render edge so rate limits always key on the real client IP, never a spoofed `X-Forwarded-For` entry).
- [ ] **Rotate / verify `MFA_ENCRYPTION_KEY` (or `JWT_SECRET` stability)** across environments so encrypted TOTP secrets remain decryptable across redeploys and rollovers.
- [ ] **Set up `MFA` on all staff `ADMIN` accounts** (`admin@velyrion.com`, `sidvelshastri@gmail.com`) and store recovery backup codes securely offline.
- [ ] **Test cross-origin Google OAuth cookie flow on real devices** (desktop Chrome, Safari/iOS ITP, mobile Chrome) after the `HttpOnly` cookie switch.
- [ ] **Verify `ws-manager` + `RateLimiter` with a real Redis instance** once `REDIS_URL` is attached (see P3).
- [ ] **Add MFA enforcement option for org admins / staff** (e.g., org setting `require_mfa: bool` forcing users without MFA to enroll before accessing console data).
- [ ] **Expand rate limiting to API-key/org-level quotas** (per-org events/min and concurrent ingestion quotas on top of IP-level limits).

---

## P2 — Design System, Billing, Observability & Quality Gates

### Completed & Live (do not redo)
- Repo root cleanup: moved 5 `VELYRION_*` docs into `docs/`, removed scratch `test_v2.py`, updated `.gitignore`.
- Added `.github/dependabot.yml` (pip, npm, github-actions weekly).
- Upgraded `next` `16.1.6` → `16.5.3` + `npm audit fix` (`0` high/critical/moderate vulnerabilities).
- Migrated `python-jose` → `PyJWT[crypto]>=2.10.1` + upgraded `fastapi>=0.135.0`, `python-multipart>=0.0.31`, `python-dotenv>=1.2.2`, `uvicorn[standard]>=0.34.0`.
- Blocking CI gates: `Security Audit` (`bandit -ll` 0 Med/High, `pip-audit --strict` 0 CVEs, `npm audit --omit=dev --audit-level=high` 0 vulns) and `Playwright E2E` (`desktop-chromium` + `mobile-chromium`).
- Structured JSON logging (`backend/engines/observability.py`) + SSRF-safe cooldown `AlertNotifier` + Sentry `environment` fix (`env_config.ENV_NAME`).
- Fail-closed Stripe billing (`backend/routers/billing.py`, Alembic `0003_p2_billing`, `Settings → Billing & Plans`).
- UI design-system primitives in `frontend/src/components/ui/` + `QueryClientProvider` + full migration of **17 core console & auth pages** (total inline `style={{` dropped from **1,638 → 791**; **0** across `admin`, `org`, `settings`, `policies`, `mcp-gateway`, `webhooks`, `live`, `replay`, `events`, `approvals`, `incidents`, `alerts`, `violations`, `login`, `signup`).

### Remaining P2 Items

#### A. External Keys & Live Activation (cannot be generated in code)
- [ ] **Activate Stripe Billing in Prod (and Stripe Test Mode in Dev/UAT):**
  - Set `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PRO`, `STRIPE_PRICE_ENTERPRISE`, `FRONTEND_URL`.
  - Register webhook endpoint `https://velyrion.onrender.com/api/billing/webhook` for events: `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.payment_failed`.
  - Test full upgrade → `past_due` → portal cancel/downgrade flow with Stripe test cards (`4242...`).
- [ ] **Activate Operational Error Alerting:**
  - Set `ALERT_WEBHOOK_URL` (Slack Incoming Webhook / PagerDuty Events proxy / Opsgenie) in Render `prod` & `uat`.
  - Trigger a controlled test error on `dev`/`uat` to confirm delivery + 300s cooldown deduplication.
- [ ] **Connect Sentry DSN (optional free tier):** set `SENTRY_DSN` on Render if you want stack traces + performance sampling beyond Render JSON logs.

#### B. Remaining Inline-Style UI Migration (`791` occurrences across 43 files)
Migrate incrementally onto `frontend/src/components/ui/` (`PageHeader`, `Card`, `StatCard`, `Badge`, `Button`, `Input`/`Select`/`Textarea`, `Dialog`, `Table`, `DataTable`, `Recharts`, `Zod + RHF`):

- **High-count Beta & Labs pages:**
  - [ ] `app/governance-score/page.tsx` (`72`)
  - [ ] `app/graph/page.tsx` (`51`)
  - [ ] `app/leaderboard/page.tsx` (`45`)
  - [ ] `app/sandbox/page.tsx` (`44`)
  - [ ] `app/regulatory/page.tsx` (`43`)
  - [ ] `app/status/page.tsx` (`33`)
  - [ ] `app/war-room/page.tsx` (`32`)
  - [ ] `app/mission-control/page.tsx` (`30`)
  - [ ] `app/insurance-scoring/page.tsx` (`29`)
  - [ ] `app/trust-registry/page.tsx` (`28`)
  - [ ] `app/behavioral-dna/page.tsx` (`28`)
  - [ ] `app/reports/page.tsx` (`24`)
  - [ ] `app/compare/page.tsx` (`21`)
  - [ ] `app/threat-intel/page.tsx` (`18`)
  - [ ] `app/analytics/page.tsx` (`18`)
  - [ ] `app/anomalies/page.tsx` (`16`)
  - [ ] `app/trust-mesh/page.tsx` (`16`)
  - [ ] `app/cost-optimizer/page.tsx` (`15`)
  - [ ] `app/copilot/page.tsx` (`15`)
  - [ ] `app/multi-agent/page.tsx` (`14`)
  - [ ] `app/forensics/page.tsx` (`13`)
  - [ ] `app/heatmap/page.tsx` (`11`)
  - [ ] `app/oags/page.tsx` (`9`)
- **Marketing, Public & Docs pages:**
  - [ ] `app/page.tsx` (`41`)
  - [ ] `app/docs/page.tsx` (`14`)
  - [ ] `app/security/page.tsx` (`14`)
  - [ ] `app/connect/page.tsx` (`13`)
  - [ ] `app/terms/page.tsx` (`11`)
  - [ ] `app/verify-email/page.tsx` (`6`)
  - [ ] `app/privacy/page.tsx` (`6`)
  - [ ] `app/accept-invite/page.tsx` (`5`)
  - [ ] `app/not-found.tsx` (`5`)
  - [ ] `app/reset-password/page.tsx` (`2`)
  - [ ] `app/forgot-password/page.tsx` (`2`)
- **Shared Components:**
  - [ ] `components/ConditionalLayout.tsx` (`17`)
  - [ ] `components/ConfirmModal.tsx` (`8` — can wrap Radix `Dialog`)
  - [ ] `components/UserMenu.tsx` (`7`)
  - [ ] `components/PublicShell.tsx` (`5`)
  - [ ] `components/ThemeToggle.tsx` (`2`)
  - [ ] `components/ResponsiveGoogleButton.tsx` (`1`)
  - [ ] `app/layout.tsx` (`1`)
- **Intentional dynamic CSS values (leave as-is unless moving to SVG/CSS vars):**
  - `app/dashboard/page.tsx` (`5` — dynamic `%` bar widths & Recharts tooltip)
  - `app/agents/page.tsx` (`1` — dynamic `%` budget bar width)

#### C. Expanded Testing & UX Polish
- [ ] **Expand Playwright E2E coverage** (`frontend/e2e/`):
  - Policy creation + Policy Evaluator Sandbox
  - HITL approval trigger + approve/reject flow
  - Multi-tenant isolation check (org A cannot see org B agents/events/approvals)
  - MFA setup → challenge login → backup code reuse rejection → disable
  - Suspended user/org gate screen
  - `/admin` search, filter, session drawer, org archive/restore
  - Visual screenshot regression checks across dark AND light themes on desktop (`1440×900`) and mobile (`390×844`)
- [ ] **Complete `frontend/src/lib/api.ts` cleanup:** remove unused `getLegacyToken()` stub once no callers remain; consider splitting `api.ts` (870+ lines) into domain modules (`authApi.ts`, `agentsApi.ts`, `billingApi.ts`, etc.).
- [ ] **Audit & tighten ESLint** (`npm run lint` in CI alongside `tsc --noEmit`).
- [ ] **Replace remaining `any` types** in `admin/page.tsx` and `org/page.tsx` with strict TypeScript response interfaces in `api.ts`.
- [ ] **Remove redundant legacy CSS rules** from `frontend/src/app/globals.css` (5,031 lines) after secondary/Labs pages finish migrating to Tailwind primitives.
- [ ] **Migrate `dashboard` / `analytics` / `cost-optimizer` / `threat-intel` charts** uniformly onto Recharts (including light-theme tooltip contrast polish).
- [ ] **Verify `billing.py` webhook idempotency:** persist processed Stripe `event.id` values to prevent duplicate webhook reprocessing on retries.
- [ ] **Verify `billing.py` `customer.subscription.updated` edge cases:** handle trial conversions, proration, annual plans, and `cancel_at_period_end` cleanly.
- [ ] **TypeScript SDK (`sdk-ts/`) parity & CI check:** add a `SDK (TypeScript) Check` job in `.github/workflows/ci.yml` verifying build/typecheck of `sdk-ts/` and publishing readiness (alongside Python `sdk/`).

---

## P3 — Enterprise Scale, Paid Infra & Compliance

> These items move Velyrion beyond the **\$0/mo free tier** into paid enterprise pilot / GA readiness.

### Infrastructure & Scalability
- [ ] **Always-on HA Compute:** move Render Prod (and UAT) off hibernating free tier to paid always-on instances (≥ 2 replicas with rolling zero-downtime deploys and health probes) to eliminate cold starts and `hibernate-rate-limited` 429s.
- [ ] **Co-located / Scaled Database:** upgrade Neon to paid tier with connection pooling tuning, PITR backups, automated restore drills, and read replicas for analytics/reporting queries.
- [ ] **Managed Redis (`REDIS_URL`):** attach Upstash / Render Redis to activate multi-instance distributed `RateLimiter` and `ws_manager` Redis Pub/Sub (code hooks already built in P1).
- [ ] **Background Worker Queue:** offload heavy/retried tasks (webhook fan-out with exponential backoff + DLQ, SMTP delivery, compliance PDF/report generation, Behavioral DNA / Governance Score recomputation, cold archival) to Celery / ARQ / Temporal / Redis Streams.
- [ ] **Cold-Storage Audit Archival & Retention Policies:** partition `audit_logs` by month, archive records older than retention SLA (e.g., 90/365 days) as immutable signed Parquet/JSONL objects in S3/GCS with Object Lock (WORM), while retaining cryptographic Merkle root proofs.
- [ ] **Zero-Downtime Migration Workflow:** integrate `alembic upgrade head` explicitly as a pre-deploy release command instead of relying solely on startup `_COLUMN_MIGRATIONS` (keep startup check read-only or assert head revision).
- [ ] **Backup & Disaster Recovery Drill:** document and test RPO/RTO restoration from Neon PITR + object storage archival.
- [ ] **Multi-Region & Data Residency (EU / US / APAC):** optional EU/US database & API pinning for GDPR/regulated customers.

### Enterprise Identity & Access
- [ ] **Enterprise SSO (SAML 2.0 / OIDC):** Okta, Microsoft Entra ID, Google Workspace SSO with domain verification and optional SSO-only enforcement.
- [ ] **SCIM 2.0 Directory Provisioning:** automated user creation, group sync, and instant deprovisioning from IdP.
- [ ] **Scoped, Time-Boxed Admin Impersonation ("Support Mode"):** explicit consent/ticket ID, visible banner, read-only default, immutable `PlatformAuditLog` entries for every impersonated request.
- [ ] **Custom RBAC / Fine-Grained Permissions:** customizable roles beyond `SUPER_ADMIN` / `ADMIN` / `OPERATOR` / `VIEWER` (e.g., Auditor, Security Responder, Billing Admin).
- [ ] **Hardware Security Keys (WebAuthn / Passkeys)** as phishing-resistant MFA option alongside TOTP.
- [ ] **IP Allowlisting / Conditional Access** per organization.
- [ ] **Customer-Managed Encryption Keys (CMEK / BYOK)** for sensitive payloads and MFA/webhook secrets.

### Advanced AI Security & Protocol Depth
- [ ] **Semantic / Multi-Turn Prompt Injection & Jailbreak Classifier** (beyond regex heuristics — see [VELYRION_Security_Boundaries_Roadmap.md](./VELYRION_Security_Boundaries_Roadmap.md)).
- [ ] **GPU / KV-Cache / Inference-Layer Side-Channel Mitigations & TEE Attestation** (confidential computing / AWS Nitro / Azure Confidential / GCP Confidential GKE integration — see [VELYRION_Security_Boundaries_Roadmap.md](./VELYRION_Security_Boundaries_Roadmap.md)).
- [ ] **External Merkle Root Anchoring:** periodically anchor org Merkle roots to an immutable external log/timestamp authority (RFC 3161 TSA or Sigstore/Rekor) for independent tamper evidence.
- [ ] **Full Cloud Connector Marketplace & Live Verified Tests:** end-to-end automated integration tests against real AWS Bedrock/STS, Azure OpenAI/Entra ID, and GCP Vertex AI/Workload Identity test projects.
- [ ] **Real MCP Upstream Mutual TLS (mTLS)** and signed webhook HMAC verification headers (`X-Velyrion-Signature`) on outbound customer webhooks.

### Security Assurance, Legal & Compliance
- [ ] **Independent Third-Party Penetration Test** (web app, API, auth/CSRF/MFA, multi-tenant isolation, MCP gateway, SSRF/rebinding, covert channels) + remediation report.
- [ ] **Bug Bounty / Responsible Disclosure Program** (`/.well-known/security.txt`).
- [ ] **SOC 2 Type I → Type II Audit** (policies, access reviews, change management evidence, incident response drills, vendor risk assessments, Vanta/Drata integration).
- [ ] **ISO 27001 / GDPR DPA / HIPAA BAA** readiness & legal review of `terms` and `privacy` pages.
- [ ] **Public Status Page & SLA Monitoring** (replace/complement free-tier UptimeRobot checks with multi-region alerting + incident history page).
- [ ] **Load & Chaos Testing** (`k6` / `locust` benchmark documenting true p50/p95/p99 policy-eval latency under concurrency to replace target-only `< 15ms` claims with measured SLA data).

---

## Other — Maintenance, Debt & Open PRs

### Dependabot Hygiene (Resolved 2026-12-31)
- Closed all 13 initial `main`-targeted Dependabot PRs (`#47–#59`), all of which violated `Enforce Strict Promotion Order` (`dev → uat → main`).
  - `#59` (`react-dom` `19.2.3 → 19.3.1` without `react`): `ERESOLVE` peer mismatch (`react-dom@19.3.1` requires `react@^19.3.1`).
  - `#58` (`typescript` `5.9.3 → 7.1.2`): `ERESOLVE` (`eslint-config-next@16.5.3` requires `typescript >=4.8.4 <6.1.0`).
  - `#53` (`@tanstack/react-table` `8.21.3 → 9.3.8`): major breaking API rewrite (`useReactTable` / `getCoreRowModel` / `ColumnDef` arity).
  - `#47–#52`, `#54–#57`: targeted `main` directly instead of `dev`.
- Updated `.github/dependabot.yml` with `target-branch: "dev"`, grouped updates (`react`, `nextjs`, `frontend-minor-and-patch`, `backend-minor-and-patch`, `github-actions`), and `ignore` rules for `semver-major` bumps of `typescript` and `@tanstack/react-table`.
- [ ] **Revisit intentional major upgrades later** when upstream supports them: `@tanstack/react-table` v9 (rewrite `components/ui/data-table.tsx`, `agents/page.tsx`, `events/page.tsx`) and `typescript` v7 (once `eslint-config-next` lifts `<6.1.0`).

### Code Quality & Deprecation Cleanup
- [ ] **Replace `datetime.utcnow()`** across backend routers/models/engines/tests (~300 pytest deprecation warnings) with `datetime.now(timezone.utc)` (stripping `tzinfo` only where SQLAlchemy naive `DateTime` columns require it, or migrate DB columns to `DateTime(timezone=True)` via Alembic `0004`).
- [ ] **Migrate Pydantic v1 `class Config:`** in `backend/schemas.py` to `model_config = ConfigDict(from_attributes=True)`.
- [ ] **Check `starlette` `python_multipart` warning** and remove any remaining unused imports.
- [x] **Add `target-branch: "dev"` to `.github/dependabot.yml`** and group updates to reduce PR noise (promoted `dev → uat → main`).
- [ ] **Upgrade GitHub Actions** (`#47`, `#48`, `#49`) to eliminate the Node.js 20 deprecation warning on runners.
- [ ] **Add OpenAPI / API contract docs check** & automated Python SDK (`sdk/`) pytest suite to CI (currently CI only runs an import smoke check on `sdk/`).
- [ ] **Document `docs/` paths in `README.md`** and refresh `docs/VELYRION_Deployment_Guide.md` & `docs/VELYRION_Operations_Guide.md` (and regenerate `.docx` via `generate_docs.py` if still needed) to reflect P1/P2 features (`HttpOnly` cookies + `/backend-api`, MFA, Alembic `0003_p2_billing`, `PyJWT`, Stripe, JSON logs, `ALERT_WEBHOOK_URL`).
- [ ] **Local workspace hygiene (optional):** `velyrion.db` (446 KB local SQLite) and `generate_docs.py` remain untracked/gitignored locally—keep or archive if no longer needed.
- [ ] **Sync `dev` branch forward** whenever Dependabot or hotfix PRs merge into `main`, so `dev`, `uat`, and `main` stay aligned.
- [ ] **Replace fake/hardcoded `period = "2025-Q1"` default** in `frontend/src/lib/api.ts` (`getComplianceReport`) with the current dynamic quarter.
- [ ] **Add pre-commit hooks** (`ruff`, `tsc --noEmit`, `bandit` fast check) for faster local feedback.
