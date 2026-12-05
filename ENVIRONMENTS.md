# VELYRION 3-Environment Promotion Architecture (`dev` → `uat` → `prod`)

Nothing goes directly from `dev` to `prod` (or skips `dev` → `uat`).

## 1. Branch & Deployment Mapping

| Environment | Git Branch | Neon DB Branch | Render Backend | Vercel Frontend | `ENV` Variable |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **DEV** | `dev` | `dev` | `velyrion-api-dev` | `velyrion-dev` | `ENV=dev` |
| **UAT** | `uat` | `uat` | `velyrion-api-uat` | `velyrion-uat` | `ENV=uat` |
| **PROD** | `main` | `main` (prod) | `velyrion` (prod) | `velyrion.com` | `ENV=prod` |

## 2. Automated Enforcement (CI Gate)
- [promotion-gate.yml](.github/workflows/promotion-gate.yml) blocks any Pull Request:
  - Into `uat` unless `head_ref == dev`
  - Into `main` (`prod`) unless `head_ref == uat`
- [ci.yml](.github/workflows/ci.yml) runs `npx tsc --noEmit`, `next build`, and `pytest tests/ -v` on `dev`, `uat`, and `main`.

## 3. Required GitHub Branch Protection Rules (One-Time Repo Setup)
In **GitHub → Settings → Branches → Add branch protection rule**:
1. Protect **`uat`**:
   - Require a pull request before merging (no direct pushes).
   - Require status checks to pass: `Enforce Strict Promotion Order`, `Frontend Build`, `Backend Check`, `SDK Check`.
2. Protect **`main`** (`prod`):
   - Require a pull request before merging + at least 1 approving reviewer (no direct pushes).
   - Require status checks to pass: `Enforce Strict Promotion Order`, `Frontend Build`, `Backend Check`, `SDK Check`.
3. Protect **`dev`**:
   - Require CI status checks (`Frontend Build`, `Backend Check`, `SDK Check`) before merging feature PRs.

## 4. Per-Environment Backend & Frontend Env Vars

### Backend (Render)
Set distinct values per service (`dev`, `uat`, `prod`):
- `ENV`: `dev` | `uat` | `prod`
- `DATABASE_URL`: Neon connection string for that environment's Neon branch (`dev`, `uat`, or `main`)
- `JWT_SECRET`: Unique 32+ char secret per environment
- `CORS_ORIGINS`: Exact frontend origin URL for that environment
- `FRONTEND_URL`: Exact frontend URL for invite & password-reset links
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`
- `GOOGLE_CLIENT_ID`

### Frontend (Vercel / Hosting)
- `NEXT_PUBLIC_API_URL`: Backend URL for that environment (`dev`, `uat`, or `prod`)
- `NEXT_PUBLIC_GOOGLE_CLIENT_ID`: Google OAuth Client ID
- `NEXT_PUBLIC_HIDE_DEMO`: `false` on `dev`, `true` on `uat` and `prod`
