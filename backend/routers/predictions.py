"""Predictions Router — AI-powered risk predictions (auth-protected, user-scoped)."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from database import get_db
from models import Agent, User
from engines.risk_predictor import predict_agent_risk, predict_all_agents
from auth import get_current_user
from routers.user_scope import get_user_agent_ids

router = APIRouter(prefix="/api/predictions", tags=["predictions"])


@router.get("")
async def get_all_predictions(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get risk predictions for user's accessible org agents — sorted by risk score."""
    allowed_ids = set(await get_user_agent_ids(user, db))
    if not allowed_ids:
        return []
    all_preds = await predict_all_agents(db)
    return [p for p in all_preds if p.get("agent_id") in allowed_ids]


@router.get("/{agent_id}")
async def get_agent_prediction(
    agent_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    allowed_ids = await get_user_agent_ids(user, db)
    agent = await db.get(Agent, agent_id)
    if not agent or agent.agent_id not in allowed_ids:
        raise HTTPException(404, "Agent not found")
    return await predict_agent_risk(db, agent)
