"use client";
import { useEffect, useState, useCallback } from "react";
import { api } from "@/lib/api";
import { usePermissions } from "@/lib/auth";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, statusBadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { Webhook as WebhookIcon, CheckCircle2, XCircle } from "lucide-react";

interface Webhook {
  id: number;
  name: string;
  url: string;
  channel: string;
  events: string[];
  severity_filter: string[];
  enabled: boolean;
  deliveries: number;
  failures: number;
}

interface Delivery {
  alert_id: string;
  type: string;
  agent_id: string;
  description: string;
  severity: string;
  channel: string;
  delivered: boolean;
  timestamp: string;
}

const CHANNELS = [
  { value: "slack", label: "Slack", border: "border-l-[#4A154B]" },
  { value: "pagerduty", label: "PagerDuty", border: "border-l-[#06AC38]" },
  { value: "custom", label: "Custom URL", border: "border-l-indigo-500" },
];

const EVENT_TYPES = ["VIOLATION", "INCIDENT", "ANOMALY", "HITL_REQUIRED", "RESOLUTION"];
const SEVERITIES = ["CRITICAL", "HIGH", "MEDIUM", "LOW"];

export default function WebhooksPage() {
  const [webhooks, setWebhooks] = useState<Webhook[]>([]);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [testResult, setTestResult] = useState<{ id: number; success: boolean; message: string } | null>(null);
  const { canManageWebhooks } = usePermissions();

  const reload = useCallback(() => {
    Promise.all([api.getWebhooks(), api.getWebhookDeliveries(20)]).then(([wh, dl]) => {
      setWebhooks(wh);
      setDeliveries(dl);
      setLoading(false);
    });
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const handleToggle = async (id: number) => {
    await api.toggleWebhook(id);
    reload();
  };

  const handleTest = async (id: number) => {
    setTestResult(null);
    const result = await api.testWebhook(id);
    setTestResult({ id, ...result });
    setTimeout(() => setTestResult(null), 5000);
  };

  const handleDelete = async (id: number) => {
    await api.deleteWebhook(id);
    reload();
  };

  const channelInfo = (ch: string) => CHANNELS.find((c) => c.value === ch) || CHANNELS[2];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Webhook Integrations"
        description="Route governance events to Slack, PagerDuty, or any HTTP endpoint"
        actions={
          canManageWebhooks && (
            <Button onClick={() => setShowForm(!showForm)}>
              {showForm ? "Close" : "+ Add Webhook"}
            </Button>
          )
        }
      />

      {!canManageWebhooks && (
        <div className="rounded-lg border border-slate-500/25 bg-slate-500/10 px-3.5 py-2 text-xs text-[var(--text-muted)]">
          Viewer / Operator mode: Read-only access to webhook destinations. Creating, testing, or deleting webhooks requires Administrator privileges.
        </div>
      )}

      {showForm && canManageWebhooks && (
        <WebhookForm
          onDone={() => {
            setShowForm(false);
            reload();
          }}
        />
      )}

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Skeleton className="h-36 w-full" />
          <Skeleton className="h-36 w-full" />
        </div>
      ) : webhooks.length === 0 ? (
        <Card>
          <CardContent className="py-14 text-center text-[var(--text-muted)]">
            <WebhookIcon className="mx-auto mb-3.5 h-11 w-11 opacity-50" />
            <h3 className="mb-1 text-base font-semibold text-[var(--text-primary)]">
              No webhooks configured
            </h3>
            <p className="mb-4 text-xs">
              Add a Slack, PagerDuty, or custom webhook to receive real-time governance alerts
            </p>
            {canManageWebhooks && (
              <Button size="sm" onClick={() => setShowForm(true)}>
                + Configure First Webhook
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {webhooks
            .filter((w) => !w.name.startsWith("[DELETED]"))
            .map((wh) => {
              const ch = channelInfo(wh.channel);
              const totalDeliveries = wh.deliveries + wh.failures;
              const successRate =
                totalDeliveries > 0 ? Math.round((wh.deliveries / totalDeliveries) * 100) : 100;

              return (
                <Card
                  key={wh.id}
                  className={cn(
                    "border-l-[3px]",
                    wh.enabled ? ch.border : "border-l-slate-600 opacity-60"
                  )}
                >
                  <CardContent className="space-y-3 p-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[15px] font-bold text-[var(--text-primary)]">
                            {wh.name}
                          </span>
                          <Badge variant={wh.enabled ? "success" : "secondary"}>
                            {wh.enabled ? "ACTIVE" : "DISABLED"}
                          </Badge>
                        </div>
                        <div className="mt-1 truncate font-mono text-[11px] text-[var(--text-muted)]">
                          {wh.url.length > 55 ? `${wh.url.slice(0, 52)}...` : wh.url}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {canManageWebhooks ? (
                          <>
                            <Button variant="secondary" size="sm" onClick={() => handleTest(wh.id)}>
                              Test
                            </Button>
                            <Button variant="warning" size="sm" onClick={() => handleToggle(wh.id)}>
                              {wh.enabled ? "Disable" : "Enable"}
                            </Button>
                            <Button variant="destructive" size="sm" onClick={() => handleDelete(wh.id)}>
                              Delete
                            </Button>
                          </>
                        ) : (
                          <span className="text-[11px] italic text-[var(--text-muted)]">Read-only</span>
                        )}
                      </div>
                    </div>

                    {testResult && testResult.id === wh.id && (
                      <div
                        className={cn(
                          "flex items-center gap-2 rounded-md border px-3 py-2 text-xs",
                          testResult.success
                            ? "border-emerald-500/30 bg-emerald-500/12 text-emerald-400"
                            : "border-red-500/30 bg-red-500/12 text-red-400"
                        )}
                      >
                        {testResult.success ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>{testResult.message}</span>
                      </div>
                    )}

                    <div className="flex gap-4 text-xs">
                      <span>
                        <span className="text-[var(--text-muted)]">Delivered: </span>
                        <strong className="text-emerald-400">{wh.deliveries}</strong>
                      </span>
                      <span>
                        <span className="text-[var(--text-muted)]">Failed: </span>
                        <strong className={wh.failures > 0 ? "text-red-400" : "text-[var(--text-muted)]"}>
                          {wh.failures}
                        </strong>
                      </span>
                      <span>
                        <span className="text-[var(--text-muted)]">Rate: </span>
                        <strong
                          className={
                            successRate >= 95
                              ? "text-emerald-400"
                              : successRate >= 80
                              ? "text-amber-400"
                              : "text-red-400"
                          }
                        >
                          {successRate}%
                        </strong>
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-1">
                      {wh.events.map((ev) => (
                        <Badge key={ev} variant="purple">
                          {ev}
                        </Badge>
                      ))}
                      {wh.severity_filter.map((s) => (
                        <Badge key={s} variant={statusBadgeVariant(s)}>
                          {s}
                        </Badge>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
        </div>
      )}

      <Card className="overflow-hidden">
        <CardHeader className="border-b border-[var(--border-subtle)] py-3.5">
          <CardTitle>Recent Alert Deliveries</CardTitle>
        </CardHeader>
        {deliveries.length === 0 ? (
          <div className="p-8 text-center text-xs text-[var(--text-muted)]">No deliveries yet</div>
        ) : (
          <div className="max-h-[360px] divide-y divide-[var(--border-subtle)] overflow-y-auto">
            {deliveries.map((d, i) => (
              <div
                key={d.alert_id || i}
                className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-xs"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  {d.delivered ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5 shrink-0 text-red-400" />
                  )}
                  <Badge variant={statusBadgeVariant(d.severity)}>{d.severity}</Badge>
                  <code className="rounded bg-[var(--bg-secondary)] px-1.5 py-0.5 text-[10px] text-cyan-400">
                    {d.type}
                  </code>
                  <span className="max-w-[380px] truncate">{d.description}</span>
                </div>
                <div className="flex items-center gap-2.5 text-[var(--text-muted)]">
                  <span>{d.channel}</span>
                  <span className="font-mono text-[10px]">{d.agent_id}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

function WebhookForm({ onDone }: { onDone: () => void }) {
  const [form, setForm] = useState({
    name: "",
    url: "",
    channel: "custom",
    events: [...EVENT_TYPES],
    severity_filter: [...SEVERITIES],
    slack_channel: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const toggleEvent = (ev: string) => {
    setForm((f) => ({
      ...f,
      events: f.events.includes(ev) ? f.events.filter((e) => e !== ev) : [...f.events, ev],
    }));
  };

  const toggleSeverity = (s: string) => {
    setForm((f) => ({
      ...f,
      severity_filter: f.severity_filter.includes(s)
        ? f.severity_filter.filter((x) => x !== s)
        : [...f.severity_filter, s],
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name || !form.url) {
      setError("Name and URL are required");
      return;
    }
    setSubmitting(true);
    try {
      await api.createWebhook(form);
      onDone();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Register Webhook</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-400">{error}</div>
          )}

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div>
              <Label htmlFor="wh-name">Name *</Label>
              <Input
                id="wh-name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Slack #security-alerts"
                required
              />
            </div>
            <div>
              <Label htmlFor="wh-url">Endpoint URL *</Label>
              <Input
                id="wh-url"
                value={form.url}
                onChange={(e) => setForm({ ...form, url: e.target.value })}
                placeholder="https://hooks.slack.com/services/..."
                required
              />
            </div>
            <div>
              <Label htmlFor="wh-channel">Channel Type</Label>
              <Select
                id="wh-channel"
                value={form.channel}
                onChange={(e) => setForm({ ...form, channel: e.target.value })}
              >
                {CHANNELS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div>
            <Label>Events to Forward</Label>
            <div className="flex flex-wrap gap-2">
              {EVENT_TYPES.map((ev) => (
                <Button
                  key={ev}
                  type="button"
                  size="sm"
                  variant={form.events.includes(ev) ? "default" : "outline"}
                  onClick={() => toggleEvent(ev)}
                >
                  {ev}
                </Button>
              ))}
            </div>
          </div>

          <div>
            <Label>Severity Filter</Label>
            <div className="flex flex-wrap gap-2">
              {SEVERITIES.map((s) => (
                <Button
                  key={s}
                  type="button"
                  size="sm"
                  variant={form.severity_filter.includes(s) ? "warning" : "outline"}
                  onClick={() => toggleSeverity(s)}
                >
                  {s}
                </Button>
              ))}
            </div>
          </div>

          <Button type="submit" disabled={submitting}>
            {submitting ? "Creating..." : "Create Webhook"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
