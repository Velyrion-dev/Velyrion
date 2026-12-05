"""Copilot Router — governance AI assistant powered by real org-scoped fleet data."""

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from database import get_db
from models import Agent, Violation, AuditLog, Anomaly, RegulatoryAssessment, User
from pydantic import BaseModel
from auth import get_current_user
from routers.user_scope import get_user_agent_ids, get_user_org_id

router = APIRouter(prefix="/api/copilot", tags=["copilot"])


class CopilotQuery(BaseModel):
    query: str


@router.post("/ask")
async def ask_copilot(data: CopilotQuery, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    q = data.query.lower()

    agent_ids = await get_user_agent_ids(user, db)
    org_id = await get_user_org_id(user, db)

    if agent_ids:
        agents = (await db.execute(select(Agent).where(Agent.agent_id.in_(agent_ids)))).scalars().all()
        total_events = (await db.execute(select(func.count()).select_from(AuditLog).where(AuditLog.agent_id.in_(agent_ids)))).scalar() or 0
        anomaly_count = (await db.execute(select(func.count()).select_from(Anomaly).where(Anomaly.agent_id.in_(agent_ids)))).scalar() or 0
    else:
        agents = []
        total_events = 0
        anomaly_count = 0

    total_cost = sum(a.total_cost_usd for a in agents)
    total_violations = sum(a.total_violations for a in agents)
    active_agents = [a for a in agents if a.status == "ACTIVE"]
    high_risk = [a for a in agents if a.total_violations > 3]
    over_budget = [a for a in agents if a.max_token_budget > 0 and (a.tokens_used / a.max_token_budget) > 0.85]

    if any(w in q for w in ["risk", "dangerous", "threat"]):
        if not high_risk:
            return {
                "response": f"**All clear.** No agents are currently flagged as high risk. All {len(agents)} accessible agents have 3 or fewer violations.\n\n**Recommendation:** Continue monitoring with current runtime policies.",
                "data_points": len(agents),
            }
        agent_list = "\n".join(f"- **{a.agent_name}** — {a.total_violations} violations, ${a.total_cost_usd:.2f}" for a in high_risk[:5])
        return {
            "response": f"**{len(high_risk)} agent(s) flagged as high risk:**\n\n{agent_list}\n\n**Recommendation:** Review `allowed_tools` and enforce human-in-the-loop approvals.",
            "data_points": len(agents),
        }

    if any(w in q for w in ["cost", "spend", "expensive", "reduce", "save"]):
        top = sorted(agents, key=lambda a: a.total_cost_usd, reverse=True)[:1]
        top_name = top[0].agent_name if top else "N/A"
        top_cost = top[0].total_cost_usd if top else 0
        return {
            "response": f"**Total fleet cost: ${total_cost:.2f}**\n\nTop spender: **{top_name}** at ${top_cost:.2f}\n\n**3 ways to reduce costs:**\n1. Route routine tasks to lower-cost models\n2. Enforce token-budget caps per agent\n3. Set stricter per-action cost limits\n\n**Estimated optimization target: ${total_cost * 0.15:.2f}/month**",
            "data_points": total_events,
        }

    if any(w in q for w in ["budget", "alert", "token"]):
        if not over_budget:
            return {
                "response": "**All agents within budget.** No agents exceed 85% of their token budget.\n\n**Tip:** Set proactive webhook alerts at 70%.",
                "data_points": len(agents),
            }
        agent_list = "\n".join(f"- **{a.agent_name}** — {round((a.tokens_used / a.max_token_budget) * 100)}% used" for a in over_budget[:5])
        return {
            "response": f"**{len(over_budget)} agent(s) approaching budget limit:**\n\n{agent_list}\n\n**Recommendation:** Increase budgets or tighten prompt/loop limits.",
            "data_points": len(agents),
        }

    if any(w in q for w in ["polic", "recommend", "new agent"]):
        return {
            "response": "**Recommended baseline policies for new agents:**\n\n1. **Tool Whitelist** — Only allow explicitly approved tools\n2. **Budget Cap** — Max 50,000 tokens during initial rollout\n3. **Human Review** — Require approval for destructive or financial operations\n4. **Rate Limit** — Cap actions per hour to prevent runaway recursion\n5. **Kill Switch** — Auto-lock on critical boundary violations",
            "data_points": len(agents),
        }

    if any(w in q for w in ["compliance", "regulation", "audit"]):
        reg_stmt = select(RegulatoryAssessment)
        if org_id:
            reg_stmt = reg_stmt.where(RegulatoryAssessment.org_id == org_id)
        regs = (await db.execute(reg_stmt)).scalars().all()
        if regs:
            lines = "\n".join(f"- **{r.regulation_name}** — {r.compliance_rate}% compliant" for r in regs)
        else:
            lines = "- Run a compliance assessment on **/regulatory** to generate live scores."
        return {
            "response": f"**Compliance Posture:**\n\n{lines}\n\nVisit **/regulatory** for clause-level details and exportable audit packs.",
            "data_points": total_events,
        }

    if any(w in q for w in ["anomal", "trend", "pattern"]):
        return {
            "response": f"**Anomaly Analysis:**\n\n- **{total_violations}** total violations across {len(agents)} agents\n- **{anomaly_count}** anomalies detected\n- **{len(active_agents)}** active agents monitored\n\nVisit **/threat-intel** for pattern breakdown.",
            "data_points": total_events,
        }

    return {
        "response": f"Analyzed {len(agents)} agents and {total_events} audit events.\n\n**Fleet Summary:**\n- {len(active_agents)} active agents\n- ${total_cost:.2f} total spend\n- {total_violations} violations\n\nAsk about risk, costs, budget, policies, compliance, or anomalies.",
        "data_points": total_events,
    }
