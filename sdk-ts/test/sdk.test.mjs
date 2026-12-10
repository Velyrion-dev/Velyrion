import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { Velyrion, ActionBlockedError, ApprovalRequiredError } from "../dist/index.js";

test("offline Ed25519 decision receipt verification succeeds and rejects tampering", async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const jwk = publicKey.export({ format: "jwk" });

  const header = Buffer.from(JSON.stringify({ alg: "EdDSA", typ: "velyrion-receipt+jwt" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({
    decision: "ALLOW",
    agent_id: "agt-1",
    exp: Math.floor(Date.now() / 1000) + 300,
  })).toString("base64url");
  const sig = crypto.sign(null, Buffer.from(`${header}.${payload}`, "ascii"), privateKey).toString("base64url");
  const token = `${header}.${payload}.${sig}`;

  const decoded = await Velyrion.verifyReceiptOffline(token, jwk);
  assert.equal(decoded.decision, "ALLOW");
  assert.equal(decoded.agent_id, "agt-1");

  const tampered = `${header}.${Buffer.from('{"decision":"ALLOW","agent_id":"evil"}').toString("base64url")}.${sig}`;
  await assert.rejects(() => Velyrion.verifyReceiptOffline(tampered, jwk));
});

test("fail-closed guard prevents wrapped execution when gateway is unreachable", async () => {
  const v = new Velyrion({ apiKey: "vlr_sk_test", apiUrl: "http://127.0.0.1:1", failClosed: true, timeoutMs: 300 });
  let ran = false;
  const protectedTool = v.guard({ agentId: "agt-1", tool: "wire_transfer" }, () => {
    ran = true;
    return "executed";
  });

  await assert.rejects(() => protectedTool(), ActionBlockedError);
  assert.equal(ran, false, "Wrapped side effect must NOT execute when pre-check fails closed");
});

test("ApprovalRequiredError preserves approvalId and waitForApproval polls until approved", async () => {
  const err = new ApprovalRequiredError("Refund needs review", "evt-1", "req-42");
  assert.equal(err.approvalId, "req-42");

  const origFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (url) => {
    calls += 1;
    if (String(url).includes("/api/auth/workload")) {
      return new Response(JSON.stringify({ access_token: "workload_jwt_tok" }), { status: 200 });
    }
    const approved = calls >= 3;
    return new Response(JSON.stringify({
      request_id: "req-42",
      agent_id: "agt-1",
      status: approved ? "APPROVED" : "PENDING",
      decided: approved,
      approved,
    }), { status: 200 });
  };
  try {
    const v = new Velyrion({ apiKey: "", apiUrl: "https://api.example.com" });
    const tok = await v.exchangeWorkloadToken({ assertion: "oidc.assertion", orgSlug: "demo" });
    assert.equal(tok, "workload_jwt_tok");
    const status = await v.waitForApproval("req-42", { pollIntervalMs: 5, timeoutMs: 1000 });
    assert.equal(status.approved, true);
  } finally {
    globalThis.fetch = origFetch;
  }
});
