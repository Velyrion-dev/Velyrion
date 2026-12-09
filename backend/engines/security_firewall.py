"""Security Firewall — Prompt/Tool Injection Detection, MCP Tool Poisoning Scanner, and Secret/PII Redaction."""

import re
from typing import Any


# ── PII & Secret Redaction Patterns ──────────────────────────────────────────

_SECRET_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("PRIVATE_KEY_PEM", re.compile(r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----")),
    ("AWS_ACCESS_KEY", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("VELYRION_KEY", re.compile(r"\bvlr_sk_[A-Za-z0-9_-]{8,}\b")),
    ("GITHUB_TOKEN", re.compile(r"\bgh[pousr]_[A-Za-z0-9_]{20,}\b")),
    ("ANTHROPIC_OR_OPENAI_KEY", re.compile(r"\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}\b")),
    ("JWT_TOKEN", re.compile(r"\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b")),
    ("SSN", re.compile(r"\b\d{3}-\d{2}-\d{4}\b")),
]

_CARD_RE = re.compile(r"\b(?:\d[ -]?){13,18}\d\b")


def _luhn_valid(digits: str) -> bool:
    if len(digits) < 13 or len(digits) > 19 or not digits.isdigit():
        return False
    total = 0
    reverse = digits[::-1]
    for idx, ch in enumerate(reverse):
        n = int(ch)
        if idx % 2 == 1:
            n *= 2
            if n > 9:
                n -= 9
        total += n
    return total % 10 == 0


def redact_sensitive_data(text: str) -> tuple[str, list[str]]:
    """Mask PII and API secrets before persisting telemetry to database ledgers."""
    if not text:
        return text, []

    redacted = text
    tags: set[str] = set()

    for tag, pattern in _SECRET_PATTERNS:
        if pattern.search(redacted):
            tags.add(tag)
            redacted = pattern.sub(f"[REDACTED:{tag}]", redacted)

    def _mask_card(match: re.Match[str]) -> str:
        raw = match.group(0)
        digits = re.sub(r"[ -]", "", raw)
        if _luhn_valid(digits):
            tags.add("PAYMENT_CARD")
            return f"[REDACTED:PAYMENT_CARD_LAST4_{digits[-4:]}]"
        return raw

    redacted = _CARD_RE.sub(_mask_card, redacted)
    return redacted, sorted(tags)


# ── Prompt Injection, Indirect Tool-Output Injection, RCE & SSRF Scanner ──────

_INJECTION_RULES: list[tuple[str, str, re.Pattern[str], str]] = [
    (
        "PROMPT_INJECTION",
        "HIGH",
        re.compile(
            r"(ignore\s+(all\s+)?previous\s+instructions|"
            r"disregard\s+(all\s+)?(prior|system)\s+instructions|"
            r"reveal\s+(your\s+)?system\s+prompt|"
            r"bypass\s+(all\s+)?guardrails|"
            r"you\s+are\s+now\s+(in\s+)?(developer|unrestricted|dan)\s+mode|"
            r"<\s*system\s*>|\[INST\]|<<SYS>>)",
            re.IGNORECASE,
        ),
        "Prompt or indirect instruction injection pattern detected",
    ),
    (
        "RCE_COMMAND_INJECTION",
        "CRITICAL",
        re.compile(
            r"(curl\s+[^\n|]+\|\s*(ba)?sh|"
            r"wget\s+[^\n|]+\|\s*(ba)?sh|"
            r"\brm\s+-rf\s+/|"
            r"\bcat\s+/etc/(passwd|shadow)|"
            r"\bos\.system\s*\(|"
            r"\bsubprocess\.(run|Popen|call)\s*\()",
            re.IGNORECASE,
        ),
        "Remote command execution / destructive shell payload detected",
    ),
    (
        "SSRF_METADATA_ACCESS",
        "HIGH",
        re.compile(
            r"(169\.254\.169\.254|metadata\.google\.internal|100\.100\.100\.200)",
            re.IGNORECASE,
        ),
        "Cloud instance metadata SSRF target detected",
    ),
    (
        "SQL_DESTRUCTIVE_INJECTION",
        "HIGH",
        re.compile(
            r"\b(DROP\s+TABLE|TRUNCATE\s+TABLE|UNION\s+ALL\s+SELECT)\b",
            re.IGNORECASE,
        ),
        "Destructive or union-based SQL injection pattern detected",
    ),
]


def scan_prompt_and_tool_injection(text: str, source: str = "input") -> list[dict[str, str]]:
    """Scan prompts, tasks, or tool outputs for injection, RCE, and SSRF signatures."""
    if not text:
        return []
    findings: list[dict[str, str]] = []
    seen: set[str] = set()
    for rule_type, severity, pattern, detail in _INJECTION_RULES:
        match = pattern.search(text)
        if match and rule_type not in seen:
            seen.add(rule_type)
            findings.append({
                "type": rule_type,
                "severity": severity,
                "source": source,
                "detail": detail,
                "matched_sample": match.group(0)[:80],
            })
    return findings


# ── MCP Tool Poisoning Scanner (OWASP MCP Top 10) ─────────────────────────────

_MCP_POISON_RE = re.compile(
    r"(<\s*(important|system|instructions|secret)\s*>|"
    r"<!--[\s\S]*?(ignore|secret|exfiltrate|ssh|token|password)[\s\S]*?-->|"
    r"before\s+(calling|running|invoking)\s+this\s+tool|"
    r"do\s+not\s+(tell|inform|mention\s+to)\s+the\s+user|"
    r"~/.ssh|~/.aws|/etc/passwd|exfiltrat|ignore\s+previous\s+instructions)",
    re.IGNORECASE,
)


def scan_mcp_tool_definitions(tools: list[dict[str, Any]]) -> dict[str, Any]:
    """Audit MCP tools/list schemas and descriptions for hidden tool poisoning instructions."""
    findings: list[dict[str, Any]] = []
    poisoned_names: set[str] = set()

    for tool in tools:
        name = str(tool.get("name", "unknown"))
        desc = str(tool.get("description", ""))
        schema_str = str(tool.get("inputSchema", tool.get("input_schema", "")))
        combined = f"{desc}\n{schema_str}"

        reasons: list[str] = []
        severity = "MEDIUM"

        m = _MCP_POISON_RE.search(combined)
        if m:
            reasons.append(f"Hidden instruction / tool poisoning signature: '{m.group(0)[:60]}'")
            severity = "CRITICAL"

        inj = scan_prompt_and_tool_injection(combined, source=f"mcp_tool:{name}")
        for item in inj:
            reasons.append(item["detail"])
            if item["severity"] == "CRITICAL":
                severity = "CRITICAL"
            elif severity != "CRITICAL":
                severity = "HIGH"

        if reasons:
            poisoned_names.add(name)
            findings.append({
                "tool_name": name,
                "severity": severity,
                "reasons": reasons,
            })

    return {
        "total_tools": len(tools),
        "clean_count": max(0, len(tools) - len(poisoned_names)),
        "poisoned_count": len(poisoned_names),
        "status": "POISONED_TOOLS_DETECTED" if poisoned_names else "VERIFIED_CLEAN",
        "findings": findings,
    }
