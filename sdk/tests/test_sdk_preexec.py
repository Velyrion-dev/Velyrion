"""Tests verifying Python SDK @governed pre-execution gating prevents side effects on block/failure."""

from unittest.mock import MagicMock, patch
import requests
from velyrion import ActionBlockedException, ApprovalRequiredException, Velyrion, governed


def test_governed_blocks_before_side_effect_on_403():
    executed = False
    resp = MagicMock()
    resp.status_code = 403
    resp.json.return_value = {"detail": "Tool not allowed"}

    import velyrion.decorators as dec
    dec._global_client = None

    with patch("velyrion.client.requests.request", return_value=resp):
        @governed(agent_id="ag-1", api_url="https://api.example.com", api_key="vlr_sk_test")
        def dangerous_action(x):
            nonlocal executed
            executed = True
            return x

        try:
            dangerous_action("secret")
            assert False, "Expected ActionBlockedException"
        except ActionBlockedException:
            pass

    assert executed is False, "Side effect ran even though pre-check returned 403!"


def test_governed_fail_closed_blocks_when_unreachable():
    executed = False
    import velyrion.decorators as dec
    dec._global_client = None

    with patch("velyrion.client.requests.request", side_effect=requests.exceptions.ConnectionError("down")):
        @governed(agent_id="ag-1", api_url="https://api.example.com", fail_closed=True)
        def dangerous_action():
            nonlocal executed
            executed = True

        try:
            dangerous_action()
            assert False, "Expected fail-closed ActionBlockedException"
        except ActionBlockedException:
            pass

    assert executed is False


def test_pre_check_raises_approval_required_on_hitl():
    resp = MagicMock()
    resp.status_code = 201
    resp.json.return_value = {
        "event_id": "evt-1",
        "approval_id": "req-99",
        "risk_level": "MEDIUM",
        "human_in_loop": True,
    }

    client = Velyrion(api_url="https://api.example.com", api_key="vlr_sk_test")
    with patch("velyrion.client.requests.request", return_value=resp):
        try:
            client.pre_check("ag-1", "Issue refund", "issue_refund")
            assert False, "Expected ApprovalRequiredException"
        except ApprovalRequiredException as exc:
            assert exc.event_id == "evt-1"
            assert exc.approval_id == "req-99"


def test_wait_for_approval_and_workload_token_exchange():
    pending_resp = MagicMock(status_code=200)
    pending_resp.json.return_value = {"request_id": "req-99", "status": "PENDING", "decided": False, "approved": False}
    approved_resp = MagicMock(status_code=200)
    approved_resp.json.return_value = {"request_id": "req-99", "status": "APPROVED", "decided": True, "approved": True}
    ex_resp = MagicMock(status_code=200)
    ex_resp.json.return_value = {"access_token": "eyJ_workload_jwt"}

    client = Velyrion(api_url="https://api.example.com")
    with patch("velyrion.client.requests.request", return_value=ex_resp):
        tok = client.exchange_workload_token(assertion="oidc.jwt.here", org_slug="my-org")
        assert tok == "eyJ_workload_jwt"
        assert client._headers["Authorization"] == "Bearer eyJ_workload_jwt"

    with patch("velyrion.client.requests.request", side_effect=[pending_resp, approved_resp]):
        res = client.wait_for_approval("req-99", poll_interval=0.01, timeout=2.0)
        assert res["approved"] is True
