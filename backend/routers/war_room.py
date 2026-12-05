"""War Room Router — incident management with timeline and notes."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from database import get_db
from models import WarRoomIncident, Violation, Agent, User
from pydantic import BaseModel
from datetime import datetime
from auth import get_current_user
from routers.user_scope import get_user_agent_ids, require_operator_access

router = APIRouter(prefix="/api/war-room", tags=["war-room"])


class IncidentCreate(BaseModel):
    violation_id: str | None = None
    agent_id: str
    title: str
    severity: str = "MEDIUM"
    assignee: str = "Unassigned"


class StatusUpdate(BaseModel):
    status: str


class NoteAdd(BaseModel):
    content: str
    author: str = "Operator"


@router.get("")
async def list_incidents(status: str | None = None, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    agent_ids = await get_user_agent_ids(user, db)
    if not agent_ids:
        return []
    stmt = select(WarRoomIncident).where(WarRoomIncident.agent_id.in_(agent_ids)).order_by(WarRoomIncident.created_at.desc())
    if status:
        stmt = stmt.where(WarRoomIncident.status == status)
    result = await db.execute(stmt)
    incidents = result.scalars().all()
    return [
        {
            "incident_id": i.incident_id, "violation_id": i.violation_id,
            "agent_id": i.agent_id, "title": i.title, "severity": i.severity,
            "status": i.status, "assignee": i.assignee,
            "timeline": i.timeline, "notes": i.notes,
            "created_at": str(i.created_at), "updated_at": str(i.updated_at),
        }
        for i in incidents
    ]


@router.post("")
async def create_incident(data: IncidentCreate, user: User = Depends(require_operator_access), db: AsyncSession = Depends(get_db)):
    agent_ids = await get_user_agent_ids(user, db)
    if data.agent_id not in agent_ids:
        raise HTTPException(404, "Agent not found")
    now = datetime.utcnow().isoformat()
    incident = WarRoomIncident(
        violation_id=data.violation_id, agent_id=data.agent_id,
        title=data.title, severity=data.severity, assignee=data.assignee,
        timeline=[
            {"time": now, "action": "Incident created", "actor": user.email},
            {"time": now, "action": f"Assigned to {data.assignee}", "actor": "Auto-Router"},
        ],
    )
    db.add(incident)
    await db.commit()
    return {"incident_id": incident.incident_id}


@router.put("/{incident_id}/status")
async def update_status(incident_id: str, data: StatusUpdate, user: User = Depends(require_operator_access), db: AsyncSession = Depends(get_db)):
    agent_ids = await get_user_agent_ids(user, db)
    incident = await db.get(WarRoomIncident, incident_id)
    if not incident or incident.agent_id not in agent_ids:
        raise HTTPException(404, "Incident not found")
    incident.status = data.status
    timeline = list(incident.timeline)
    timeline.append({"time": datetime.utcnow().isoformat(), "action": f"Status changed to {data.status}", "actor": user.name or user.email})
    incident.timeline = timeline
    await db.commit()
    return {"status": incident.status}


@router.post("/{incident_id}/notes")
async def add_note(incident_id: str, data: NoteAdd, user: User = Depends(require_operator_access), db: AsyncSession = Depends(get_db)):
    agent_ids = await get_user_agent_ids(user, db)
    incident = await db.get(WarRoomIncident, incident_id)
    if not incident or incident.agent_id not in agent_ids:
        raise HTTPException(404, "Incident not found")
    author = data.author if data.author and data.author != "Operator" else (user.name or user.email)
    notes = list(incident.notes)
    notes.append({"content": data.content, "author": author, "time": datetime.utcnow().isoformat()})
    incident.notes = notes
    timeline = list(incident.timeline)
    timeline.append({"time": datetime.utcnow().isoformat(), "action": f"Note: {data.content[:80]}", "actor": author})
    incident.timeline = timeline
    await db.commit()
    return {"notes_count": len(notes)}


@router.post("/auto-create")
async def auto_create_from_violations(user: User = Depends(require_operator_access), db: AsyncSession = Depends(get_db)):
    """Create war room incidents from unresolved violations in the user's scope."""
    agent_ids = await get_user_agent_ids(user, db)
    if not agent_ids:
        return {"created": 0}
    existing = (await db.execute(select(WarRoomIncident.violation_id).where(WarRoomIncident.agent_id.in_(agent_ids)))).scalars().all()
    violations = (await db.execute(
        select(Violation)
        .where(Violation.resolved == False, Violation.agent_id.in_(agent_ids))
        .order_by(Violation.timestamp.desc())
        .limit(20)
    )).scalars().all()

    created = 0
    TEAM = ["Security Lead", "DevOps Engineer", "ML Engineer", "Platform Admin"]
    for i, v in enumerate(violations):
        if v.violation_id in existing:
            continue
        now = datetime.utcnow().isoformat()
        assignee = TEAM[i % len(TEAM)]
        incident = WarRoomIncident(
            violation_id=v.violation_id, agent_id=v.agent_id,
            title=v.violation_type.replace("_", " "), severity=v.severity,
            assignee=assignee,
            timeline=[
                {"time": str(v.timestamp), "action": "Violation detected", "actor": "System"},
                {"time": now, "action": "Incident created", "actor": "Velyrion"},
                {"time": now, "action": f"Assigned to {assignee}", "actor": "Auto-Router"},
            ],
        )
        db.add(incident)
        created += 1

    await db.commit()
    return {"created": created}
