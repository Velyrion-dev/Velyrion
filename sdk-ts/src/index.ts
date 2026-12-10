export class ActionBlockedError extends Error {
  constructor(message: string, public readonly statusCode = 403) {
    super(message);
    this.name = "ActionBlockedError";
  }
}

export class ApprovalRequiredError extends Error {
  constructor(
    message: string,
    public readonly eventId = "",
    public readonly approvalId = "",
  ) {
    super(message);
    this.name = "ApprovalRequiredError";
  }
}

export interface VelyrionOptions {
  apiKey: string;
  apiUrl?: string;
  failClosed?: boolean;
  timeoutMs?: number;
}

export interface AgentEventInput {
  agentId: string;
  task: string;
  tool: string;
  inputData?: string;
  outputData?: string;
  confidence?: number;
  tokens?: number;
  costUsd?: number;
  durationMs?: number;
}

export interface DecisionReceiptResult {
  event_id: string;
  risk_level: string;
  human_in_loop: boolean;
  approval_id?: string | null;
  approval_status?: string | null;
  decision_receipt?: string | null;
  redacted_fields?: string[];
}

export interface ApprovalStatusResult {
  request_id: string;
  agent_id: string;
  status: string;
  decided: boolean;
  approved: boolean;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
}

export interface Ed25519Jwk {
  kty: "OKP";
  crv: "Ed25519";
  alg?: string;
  kid?: string;
  x: string;
}

function b64UrlToBytes(input: string): Uint8Array {
  const padLen = (4 - (input.length % 4)) % 4;
  const b64 = (input + "=".repeat(padLen)).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export class Velyrion {
  private readonly apiUrl: string;
  private apiKey: string;
  private readonly failClosed: boolean;
  private readonly timeoutMs: number;

  constructor(opts: VelyrionOptions) {
    this.apiUrl = (opts.apiUrl || "https://velyrion.onrender.com").replace(/\/+$/, "");
    this.apiKey = opts.apiKey;
    this.failClosed = opts.failClosed ?? true;
    this.timeoutMs = opts.timeoutMs ?? 10_000;
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = { "Content-Type": "application/json" };
    if (this.apiKey) {
      if (this.apiKey.startsWith("vlr_sk_")) {
        h["x-api-key"] = this.apiKey;
      } else {
        h["Authorization"] = `Bearer ${this.apiKey}`;
      }
    }
    return h;
  }

  /** Pre-execution zero-trust gate before running downstream side effects. */
  async preCheck(input: AgentEventInput): Promise<DecisionReceiptResult> {
    let res: Response;
    try {
      res = await fetch(`${this.apiUrl}/api/agent/event`, {
        method: "POST",
        headers: this.headers(),
        signal: AbortSignal.timeout(this.timeoutMs),
        body: JSON.stringify({
          agent_id: input.agentId,
          task_description: input.task,
          tool_used: input.tool,
          input_data: input.inputData ?? "",
          output_data: input.outputData ?? "",
          confidence_score: input.confidence ?? 0.95,
          token_cost: input.tokens ?? 0,
          compute_cost_usd: input.costUsd ?? 0,
          duration_ms: input.durationMs ?? 0,
        }),
      });
    } catch (err) {
      if (this.failClosed) {
        throw new ActionBlockedError(`VELYRION gateway unreachable (fail-closed): ${String(err)}`, 503);
      }
      return { event_id: "", risk_level: "UNKNOWN", human_in_loop: false };
    }

    if (res.status === 403) {
      const body = (await res.json().catch(() => ({}))) as { detail?: string };
      throw new ActionBlockedError(body.detail || "Action blocked by VELYRION policy", 403);
    }
    if (!res.ok) {
      if (this.failClosed) {
        throw new ActionBlockedError(`VELYRION gateway HTTP ${res.status} (fail-closed)`, res.status);
      }
      return { event_id: "", risk_level: "UNKNOWN", human_in_loop: false };
    }

    const data = (await res.json()) as DecisionReceiptResult;
    if (data.human_in_loop) {
      throw new ApprovalRequiredError(
        "Action queued for Human-in-the-Loop approval",
        data.event_id,
        data.approval_id ?? "",
      );
    }
    return data;
  }

  /** Poll current approval status for a paused HITL action. */
  async getApprovalStatus(requestId: string): Promise<ApprovalStatusResult> {
    const res = await fetch(`${this.apiUrl}/api/approvals/${encodeURIComponent(requestId)}/status`, {
      method: "GET",
      headers: this.headers(),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) {
      throw new ActionBlockedError(`Failed to check approval status (HTTP ${res.status})`, res.status);
    }
    return (await res.json()) as ApprovalStatusResult;
  }

  /** Wait until a paused HITL request is approved or rejected. */
  async waitForApproval(
    requestId: string,
    opts?: { pollIntervalMs?: number; timeoutMs?: number },
  ): Promise<ApprovalStatusResult> {
    const interval = opts?.pollIntervalMs ?? 2000;
    const deadline = Date.now() + (opts?.timeoutMs ?? 300_000);
    while (true) {
      const status = await this.getApprovalStatus(requestId);
      if (status.approved) return status;
      if (status.decided && !status.approved) {
        throw new ActionBlockedError(`HITL request ${requestId} rejected`, 403);
      }
      if (Date.now() >= deadline) {
        throw new ActionBlockedError(`Timed out waiting for HITL approval ${requestId}`, 408);
      }
      await new Promise((r) => setTimeout(r, interval));
    }
  }

  /** Exchange a cloud OIDC JWT (AWS/Azure/GCP/K8s) for a short-lived Velyrion bearer token. */
  async exchangeWorkloadToken(params: {
    assertion: string;
    orgId?: string;
    orgSlug?: string;
    providerId?: string;
  }): Promise<string> {
    const res = await fetch(`${this.apiUrl}/api/auth/workload`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(this.timeoutMs),
      body: JSON.stringify({
        assertion: params.assertion,
        org_id: params.orgId,
        org_slug: params.orgSlug,
        provider_id: params.providerId,
      }),
    });
    if (!res.ok) {
      throw new ActionBlockedError(`Workload token exchange failed (HTTP ${res.status})`, res.status);
    }
    const body = (await res.json()) as { access_token: string };
    this.apiKey = body.access_token;
    return body.access_token;
  }

  /** Wrap an async or sync tool with true pre-execution governance. */
  guard<TArgs extends unknown[], TOut>(
    opts: { agentId: string; tool: string; task?: (...args: TArgs) => string },
    fn: (...args: TArgs) => Promise<TOut> | TOut,
  ): (...args: TArgs) => Promise<TOut> {
    return async (...args: TArgs): Promise<TOut> => {
      const taskDesc = opts.task ? opts.task(...args) : `${opts.tool}(${JSON.stringify(args).slice(0, 120)})`;
      await this.preCheck({
        agentId: opts.agentId,
        tool: opts.tool,
        task: taskDesc,
        inputData: JSON.stringify(args).slice(0, 500),
      });
      return await fn(...args);
    };
  }

  /** Route an MCP tools/call through VELYRION's MCP Security Gateway. */
  async callMcpTool(params: {
    agentId: string;
    toolName: string;
    arguments?: Record<string, unknown>;
    serverId?: string;
    forward?: boolean;
  }): Promise<Record<string, unknown>> {
    const res = await fetch(`${this.apiUrl}/api/mcp/rpc`, {
      method: "POST",
      headers: this.headers(),
      signal: AbortSignal.timeout(this.timeoutMs),
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: globalThis.crypto.randomUUID(),
        method: "tools/call",
        agent_id: params.agentId,
        server_id: params.serverId ?? null,
        forward: params.forward ?? false,
        params: { name: params.toolName, arguments: params.arguments ?? {} },
      }),
    });
    const data = (await res.json()) as {
      result?: Record<string, unknown>;
      error?: { code?: number; message?: string };
      detail?: string;
    };
    if (res.status === 403) {
      throw new ActionBlockedError(data.detail || "MCP call blocked", 403);
    }
    if (data.error) {
      if (data.error.code === -32004) {
        throw new ApprovalRequiredError(data.error.message || "HITL approval required");
      }
      throw new ActionBlockedError(data.error.message || "MCP policy violation", 403);
    }
    return data.result || {};
  }

  /** Verify an Ed25519 JWS decision receipt completely offline using Web Crypto (Node 20+ / Edge / Browser). */
  static async verifyReceiptOffline(token: string, jwk: Ed25519Jwk): Promise<Record<string, unknown>> {
    const parts = token.split(".");
    if (parts.length !== 3) throw new Error("Invalid JWS receipt format");
    const [hdrB64, payB64, sigB64] = parts;
    const subtle = globalThis.crypto.subtle;
    const key = await subtle.importKey(
      "jwk",
      { kty: "OKP", crv: "Ed25519", x: jwk.x },
      { name: "Ed25519" },
      false,
      ["verify"],
    );
    const sigBytes = b64UrlToBytes(sigB64);
    const msgBytes = new TextEncoder().encode(`${hdrB64}.${payB64}`);
    const ok = await subtle.verify("Ed25519", key, sigBytes as unknown as BufferSource, msgBytes);
    if (!ok) throw new Error("Invalid Ed25519 receipt signature");
    const payloadJson = new TextDecoder().decode(b64UrlToBytes(payB64));
    const payload = JSON.parse(payloadJson) as Record<string, unknown>;
    if (typeof payload.exp === "number" && Math.floor(Date.now() / 1000) > payload.exp) {
      throw new Error("Decision receipt expired");
    }
    return payload;
  }
}
