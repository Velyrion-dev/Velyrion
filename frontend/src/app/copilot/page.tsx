"use client";
import React, { useEffect, useState, useRef } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  Bot,
  User as UserIcon,
  Send,
  Sparkles,
  RefreshCw,
  HelpCircle,
  ShieldCheck
} from "lucide-react";

interface Message {
  role: "user" | "copilot";
  content: string;
  timestamp: string;
  dataPoints?: number;
}

const SUGGESTIONS = [
  "Which agents have the highest risk?",
  "How can I reduce total fleet cost?",
  "Are there any agents exceeding budget?",
  "Recommend governance policies for new agents",
  "What is our regulatory compliance status?",
  "Show me recent anomaly patterns and trends",
];

function renderInlineMarkdown(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          style={{
            padding: "1px 5px",
            borderRadius: 4,
            background: "rgba(59,130,246,0.12)",
            color: "var(--accent-cyan)",
            fontSize: "0.9em",
          }}
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function renderCopilotContent(text: string): React.ReactNode {
  return text.split("\n").map((line, i, arr) => (
    <React.Fragment key={i}>
      {renderInlineMarkdown(line)}
      {i < arr.length - 1 && <br />}
    </React.Fragment>
  ));
}

export default function CopilotPage() {
  const { user } = useAuth();
  const [messages, setMessages] = useState<Message[]>([
    {
      role: "copilot",
      content: "Hello! I am the Velyrion Fleet Query Assistant (deterministic rule-based lookups over your live agent, budget, violation, and compliance records). LLM-backed reasoning is planned for a future release.",
      timestamp: new Date().toISOString(),
    },
  ]);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, thinking]);

  const handleSend = async (contentToSend: string) => {
    const text = contentToSend.trim();
    if (!text || thinking) return;

    const userMsg: Message = {
      role: "user",
      content: text,
      timestamp: new Date().toISOString(),
    };

    setMessages(prev => [...prev, userMsg]);
    setInput("");
    setThinking(true);

    try {
      const res = await api.askCopilot(text);
      setMessages(prev => [
        ...prev,
        {
          role: "copilot",
          content: res.response || "No response received from governance assistant.",
          timestamp: new Date().toISOString(),
          dataPoints: res.data_points,
        },
      ]);
    } catch (err: unknown) {
      setMessages(prev => [
        ...prev,
        {
          role: "copilot",
          content: `Failed to query assistant: ${err instanceof Error ? err.message : "Service unavailable"}`,
          timestamp: new Date().toISOString(),
        },
      ]);
    } finally {
      setThinking(false);
    }
  };

  return (
    <div className="cp-page">
      <div className="cp-header">
        <div>
          <h1 className="lb-title">Fleet Query Assistant <span style={{ fontSize: 12, fontWeight: 600, padding: "2px 8px", borderRadius: 999, background: "rgba(245,158,11,0.14)", color: "var(--accent-yellow)", verticalAlign: "middle" }}>Rule-Based Beta</span></h1>
          <p className="lb-subtitle">Deterministic queries over live audit, budget, and policy metrics (not an LLM)</p>
        </div>
      </div>

      <div className="cp-main">
        <div className="cp-chat" ref={scrollRef}>
          {messages.map((m, i) => (
            <div key={i} className={`cp-msg ${m.role}`}>
              <div className="cp-msg-avatar">
                {m.role === "copilot" ? (
                  <Bot style={{ width: 16, height: 16, color: "var(--accent-cyan)" }} />
                ) : (
                  <UserIcon style={{ width: 16, height: 16, color: "var(--accent-purple)" }} />
                )}
              </div>
              <div className="cp-msg-body">
                <div className="cp-msg-header">
                  <span className="cp-msg-author">{m.role === "copilot" ? "Query Assistant" : (user?.name || "You")}</span>
                  <span className="cp-msg-time">
                    {new Date(m.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </span>
                </div>
                <div className="cp-msg-content" style={{ lineHeight: 1.65 }}>
                  {renderCopilotContent(m.content)}
                </div>
                {m.dataPoints !== undefined && m.dataPoints > 0 && (
                  <div style={{ marginTop: 8, fontSize: 10, color: "var(--text-muted)", display: "flex", alignItems: "center", gap: 4 }}>
                    <ShieldCheck style={{ width: 12, height: 12, color: "var(--accent-green)" }} />
                    <span>Cross-referenced against {m.dataPoints} live fleet data points</span>
                  </div>
                )}
              </div>
            </div>
          ))}

          {thinking && (
            <div className="cp-msg copilot">
              <div className="cp-msg-avatar">
                <Bot style={{ width: 16, height: 16, color: "var(--accent-cyan)" }} />
              </div>
              <div className="cp-msg-body">
                <div style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--text-muted)", fontSize: 13 }}>
                  <RefreshCw style={{ width: 14, height: 14, animation: "spin 1s linear infinite" }} />
                  <span>Analyzing fleet telemetry and running policy correlations...</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Suggestions */}
        <div className="cp-suggestions">
          <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8, fontSize: 12, color: "var(--text-muted)" }}>
            <Sparkles style={{ width: 13, height: 13, color: "var(--accent-cyan)" }} />
            <span>Suggested prompts:</span>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {SUGGESTIONS.map((s, i) => (
              <button
                key={i}
                className="btn btn-secondary btn-sm"
                style={{ fontSize: 11, padding: "5px 10px" }}
                onClick={() => handleSend(s)}
                disabled={thinking}
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        {/* Input Bar */}
        <div className="cp-input-bar">
          <input
            className="cp-input"
            placeholder="Ask about agent risk, budget burn, compliance, or policy recommendations..."
            value={input}
            disabled={thinking}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => e.key === "Enter" && handleSend(input)}
          />
          <button
            className="btn btn-primary"
            onClick={() => handleSend(input)}
            disabled={thinking || !input.trim()}
          >
            <Send style={{ width: 14, height: 14 }} />
          </button>
        </div>
      </div>
    </div>
  );
}
