"""P0 Enterprise Control-Plane Tests — plan-upgrade lockdown, user/org suspension, force logout, key revocation, member assignment, and PlatformAuditLog."""

import asyncio
import os
import sys
import time
from pathlib import Path

import httpx
from sqlalchemy import update

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("DATABASE_URL", "sqlite+aiosqlite:///./test_velyrion.db")
os.environ.setdefault("ENV", "production")
os.environ.setdefault("JWT_SECRET", "test-secret-key-for-p0-control-tests")

from database import async_session, init_db  # noqa: E402
from main import app  # noqa: E402
from models import User, UserRole  # noqa: E402


async def _promote_platform_admin(user_id: str) -> None:
    async with async_session() as db:
        await db.execute(update(User).where(User.user_id == user_id).values(role=UserRole.ADMIN))
        await db.commit()


def test_p0_plan_lockdown_lifecycle_controls_and_audit_trail():
    async def _run():
        await init_db()
        ts = int(time.time() * 1000)
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            # 1. Create platform admin + customer owner + second user
            admin_email = f"p0-admin-{ts}@example.com"
            cust_email = f"p0-cust-{ts}@example.com"
            orphan_email = f"p0-orphan-{ts}@example.com"
            pw = "StrongPassword123!"

            r_admin = await client.post("/api/auth/signup", json={"name": "P0 Admin", "email": admin_email, "password": pw})
            r_cust = await client.post("/api/auth/signup", json={"name": "P0 Customer", "email": cust_email, "password": pw})
            r_orphan = await client.post("/api/auth/signup", json={"name": "P0 Orphan", "email": orphan_email, "password": pw})
            assert r_admin.status_code == 200 and r_cust.status_code == 200 and r_orphan.status_code == 200

            admin_id = r_admin.json()["user"]["user_id"]
            cust_id = r_cust.json()["user"]["user_id"]
            cust_org_id = r_cust.json()["user"]["org"]["org_id"]
            orphan_id = r_orphan.json()["user"]["user_id"]
            await _promote_platform_admin(admin_id)

            # Fresh login for platform admin JWT
            r_admin_login = await client.post("/api/auth/login", json={"email": admin_email, "password": pw})
            admin_hdr = {"Authorization": f"Bearer {r_admin_login.json()['access_token']}"}
            cust_token = r_cust.json()["access_token"]
            cust_refresh = r_cust.json()["refresh_token"]
            cust_hdr = {"Authorization": f"Bearer {cust_token}"}

            # 2. Customer SUPER_ADMIN CANNOT self-upgrade plan/quotas via PUT /api/org
            for payload in (
                {"plan": "enterprise"},
                {"max_agents": 9999},
                {"max_members": 9999},
            ):
                r_esc = await client.put("/api/org", headers=cust_hdr, json=payload)
                assert r_esc.status_code == 403, f"Expected 403 for {payload}, got {r_esc.status_code}"

            # Customer SUPER_ADMIN CAN still rename their org
            r_rename = await client.put("/api/org", headers=cust_hdr, json={"name": "Renamed Org"})
            assert r_rename.status_code == 200 and r_rename.json()["plan"] == "free"

            # 3. Non-admin CANNOT access new platform admin endpoints
            assert (await client.post(f"/api/admin/users/{orphan_id}/suspend", headers=cust_hdr, json={"reason": "x"})).status_code == 403
            assert (await client.get("/api/admin/platform-audit-log", headers=cust_hdr)).status_code == 403

            # 4. Force-logout revokes user's refresh tokens
            r_rev = await client.post(f"/api/admin/users/{cust_id}/revoke-sessions", headers=admin_hdr)
            assert r_rev.status_code == 200 and r_rev.json()["sessions_revoked"] >= 1
            r_ref_dead = await client.post("/api/auth/refresh", json={"refresh_token": cust_refresh})
            assert r_ref_dead.status_code == 401

            # 5. Suspend user blocks existing JWT, login (only after valid password), and reactivate restores
            r_sus_u = await client.post(f"/api/admin/users/{cust_id}/suspend", headers=admin_hdr, json={"reason": "ToS review"})
            assert r_sus_u.status_code == 200
            assert (await client.get("/api/agents", headers=cust_hdr)).status_code == 403
            assert (await client.post("/api/auth/login", json={"email": cust_email, "password": "WrongPassword!"})).status_code == 401
            assert (await client.post("/api/auth/login", json={"email": cust_email, "password": pw})).status_code == 403
            assert (await client.post(f"/api/admin/users/{cust_id}/unsuspend", headers=admin_hdr)).status_code == 200

            r_cust_back = await client.post("/api/auth/login", json={"email": cust_email, "password": pw})
            assert r_cust_back.status_code == 200
            cust_hdr = {"Authorization": f"Bearer {r_cust_back.json()['access_token']}"}

            # 6. Create SDK API key, suspend org -> blocks API key & non-admin JWT; revoke keys disables key permanently
            r_key = await client.post("/api/api-keys", headers=cust_hdr, json={"name": "CI Key"})
            assert r_key.status_code == 201
            raw_key = r_key.json()["secret_key"]
            r_ag = await client.post("/api/agents", headers=cust_hdr, json={"agent_name": "Keyed Agent", "owner_email": cust_email})
            assert r_ag.status_code == 201
            ag_id = r_ag.json()["agent_id"]

            assert (await client.post(f"/api/admin/orgs/{cust_org_id}/suspend", headers=admin_hdr, json={"reason": "Billing hold"})).status_code == 200
            assert (await client.get("/api/agents", headers=cust_hdr)).status_code == 403
            r_sdk_blocked = await client.post("/api/agent/event", headers={"x-api-key": raw_key}, json={
                "agent_id": ag_id,
                "agent_name": "Keyed Agent",
                "task_description": "test while org suspended",
                "tool_used": "read_invoice",
            })
            assert r_sdk_blocked.status_code == 403

            assert (await client.post(f"/api/admin/orgs/{cust_org_id}/unsuspend", headers=admin_hdr)).status_code == 200
            assert (await client.post(f"/api/admin/orgs/{cust_org_id}/revoke-api-keys", headers=admin_hdr)).status_code == 200
            r_sdk_revoked = await client.post("/api/agent/event", headers={"x-api-key": raw_key}, json={
                "agent_id": ag_id,
                "agent_name": "Keyed Agent",
                "task_description": "test after key revoke",
                "tool_used": "read_invoice",
            })
            assert r_sdk_revoked.status_code == 401

            # 7. Platform admin assigns orphan user into org and updates role
            r_assign = await client.put(
                f"/api/admin/orgs/{cust_org_id}/members/{orphan_id}/role",
                headers=admin_hdr,
                json={"role": "OPERATOR"},
            )
            assert r_assign.status_code == 200
            r_remove = await client.delete(f"/api/admin/orgs/{cust_org_id}/members/{orphan_id}", headers=admin_hdr)
            assert r_remove.status_code == 200

            # 8. Individual session & API-key inspection + single-item revocation (no raw secrets leaked)
            r_sess_list = await client.get(f"/api/admin/users/{cust_id}/sessions", headers=admin_hdr)
            assert r_sess_list.status_code == 200 and len(r_sess_list.json()) >= 1
            assert "token" not in r_sess_list.json()[0]
            tid = r_sess_list.json()[0]["token_id"]
            assert (await client.delete(f"/api/admin/users/{cust_id}/sessions/{tid}", headers=admin_hdr)).status_code == 200

            r_key2 = await client.post("/api/api-keys", headers=cust_hdr, json={"name": "Single Revoke Key"})
            assert r_key2.status_code == 201
            k2_id = r_key2.json()["key_id"]
            r_klist = await client.get(f"/api/admin/orgs/{cust_org_id}/api-keys", headers=admin_hdr)
            assert r_klist.status_code == 200 and any(k["key_id"] == k2_id for k in r_klist.json())
            assert all("key_hash" not in k and "secret_key" not in k for k in r_klist.json())
            assert (await client.delete(f"/api/admin/orgs/{cust_org_id}/api-keys/{k2_id}", headers=admin_hdr)).status_code == 200

            # 9. Soft-delete (archive) hides org by default, blocks access, restores cleanly, then permanent purge removes row
            r_arch = await client.delete(f"/api/admin/orgs/{cust_org_id}", headers=admin_hdr)
            assert r_arch.status_code == 200 and r_arch.json()["archived"] is True
            assert all(o["org_id"] != cust_org_id for o in (await client.get("/api/admin/orgs", headers=admin_hdr)).json())
            assert any(o["org_id"] == cust_org_id and o["deleted_at"] for o in (await client.get("/api/admin/orgs?include_deleted=true", headers=admin_hdr)).json())
            assert (await client.post(f"/api/admin/orgs/{cust_org_id}/restore", headers=admin_hdr)).status_code == 200
            assert any(o["org_id"] == cust_org_id and not o["deleted_at"] for o in (await client.get("/api/admin/orgs", headers=admin_hdr)).json())
            assert (await client.delete(f"/api/admin/orgs/{cust_org_id}?permanent=true", headers=admin_hdr)).status_code == 200
            assert all(o["org_id"] != cust_org_id for o in (await client.get("/api/admin/orgs?include_deleted=true", headers=admin_hdr)).json())

            # 10. Every mutation recorded in immutable PlatformAuditLog
            r_log = await client.get("/api/admin/platform-audit-log?limit=50", headers=admin_hdr)
            assert r_log.status_code == 200
            actions = {entry["action"] for entry in r_log.json()}
            for expected in (
                "USER_REVOKE_SESSIONS",
                "USER_REVOKE_SESSION",
                "USER_SUSPEND",
                "USER_REACTIVATE",
                "ORG_SUSPEND",
                "ORG_REACTIVATE",
                "ORG_REVOKE_KEYS",
                "ORG_REVOKE_KEY",
                "ORG_MEMBER_SET_ROLE",
                "ORG_MEMBER_REMOVE",
                "ORG_ARCHIVE",
                "ORG_RESTORE",
                "ORG_DELETE",
            ):
                assert expected in actions, f"Missing {expected} in {actions}"

    asyncio.run(_run())
