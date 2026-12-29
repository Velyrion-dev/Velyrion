"""Security Firewall — Prompt/Tool Injection Detection, MCP Tool Poisoning Scanner, and Secret/PII Redaction."""

import base64
import math
import re
import unicodedata
from collections import Counter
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


# ── Covert-Channel & Steganography Helpers ────────────────────────────────────

_INVISIBLE_CHARS_RE = re.compile(r"[\u200b\u200c\u200d\u200e\u200f\u2060\u2061-\u2064\u202a-\u202e\u2066-\u2069\ufeff\u00ad]")
_UNICODE_TAGS_RE = re.compile(r"[\U000e0000-\U000e007f]+")

_MARKDOWN_BEACON_RE = re.compile(
    r"!\[[^\]]*\]\(\s*(https?://[^)\s]+)\s*\)",
    re.IGNORECASE,
)
_HTML_IMG_BEACON_RE = re.compile(
    r"<img\b[^>]*\bsrc\s*=\s*['\"]?(https?://[^'\"\s>]+)",
    re.IGNORECASE,
)
_EXFIL_SINKS_RE = re.compile(
    r"(webhook\.site|requestbin|pipedream\.net|burpcollaborator|oastify|oast\.|interact\.sh)",
    re.IGNORECASE,
)
_ENCODED_PATH_SEG_RE = re.compile(r"/[A-Za-z0-9+/=_-]{24,}")
_DNS_EXFIL_HOST_RE = re.compile(
    r"\b([a-z0-9-]{32,})\.(?:[a-z0-9-]+\.)+[a-z]{2,}\b",
    re.IGNORECASE,
)
_BASE64_BLOB_RE = re.compile(r"(?<![A-Za-z0-9+/=_-])[A-Za-z0-9+/]{24,}={0,2}(?![A-Za-z0-9+/=_-])")


def _shannon_entropy(s: str) -> float:
    if not s:
        return 0.0
    counts = Counter(s)
    n = len(s)
    return -sum((c / n) * math.log2(c / n) for c in counts.values())


def _normalize_for_scan(text: str) -> str:
    """Strip invisible/zero-width/tag smuggling chars and fold NFKC homoglyphs for bypass-resistant matching."""
    cleaned = _UNICODE_TAGS_RE.sub("", text)
    cleaned = _INVISIBLE_CHARS_RE.sub("", cleaned)
    return unicodedata.normalize("NFKC", cleaned)


def _is_suspicious_beacon_url(url: str) -> bool:
    if _EXFIL_SINKS_RE.search(url):
        return True
    if "?" in url or "#" in url:
        return True
    return bool(_ENCODED_PATH_SEG_RE.search(url))


def _scan_base64_payloads(text: str) -> list[tuple[str, str, str]]:
    """Decode candidate Base64 blobs and flag only those hiding secrets, cards, or injection/RCE payloads."""
    hits: list[tuple[str, str, str]] = []
    for m in _BASE64_BLOB_RE.finditer(text):
        blob = m.group(0)
        padded = blob + "=" * (-len(blob) % 4)
        try:
            raw = base64.b64decode(padded, validate=False)
            decoded = raw.decode("utf-8")
        except Exception:
            continue
        if len(decoded) < 8:
            continue
        printable_ratio = sum(1 for ch in decoded if ch.isprintable() or ch in "\r\n\t") / len(decoded)
        if printable_ratio < 0.85:
            continue

        # Check decoded text for secrets or Luhn payment cards
        _, secret_tags = redact_sensitive_data(decoded)
        if secret_tags:
            hits.append((
                "CRITICAL",
                f"Base64-encoded secret/PII payload detected ({', '.join(secret_tags)})",
                blob[:60],
            ))
            break

        norm_decoded = _normalize_for_scan(decoded)
        for rule_type, sev, pattern, _detail in _INJECTION_RULES:
            if pattern.search(decoded) or pattern.search(norm_decoded):
                hits.append((
                    "CRITICAL" if sev == "CRITICAL" else "HIGH",
                    f"Base64-encoded {rule_type.lower()} payload detected",
                    blob[:60],
                ))
                break
        if hits:
            break
    return hits


def scan_prompt_and_tool_injection(text: str, source: str = "input") -> list[dict[str, str]]:
    """Scan prompts, tasks, tool outputs, and inter-agent payloads for injection, RCE, SSRF, and covert channels."""
    if not text:
        return []
    findings: list[dict[str, str]] = []
    seen: set[str] = set()
    normalized = _normalize_for_scan(text)

    def _add(rule_type: str, severity: str, detail: str, sample: str) -> None:
        if rule_type not in seen:
            seen.add(rule_type)
            findings.append({
                "type": rule_type,
                "severity": severity,
                "source": source,
                "detail": detail,
                "matched_sample": sample[:80],
            })

    # 1. Direct & obfuscation-normalized injection / RCE / SSRF / SQLi rules
    for rule_type, severity, pattern, detail in _INJECTION_RULES:
        match = pattern.search(text) or pattern.search(normalized)
        if match:
            _add(rule_type, severity, detail, match.group(0))

    # 2. Zero-width & Unicode-Tag ASCII smuggling steganography
    tag_match = _UNICODE_TAGS_RE.search(text)
    invis_matches = _INVISIBLE_CHARS_RE.findall(text)
    if tag_match:
        _add(
            "ZERO_WIDTH_STEGANOGRAPHY",
            "HIGH",
            "Hidden Unicode tag characters (ASCII-smuggling channel) detected",
            repr(tag_match.group(0)[:20]),
        )
    elif len(invis_matches) >= 2:
        _add(
            "ZERO_WIDTH_STEGANOGRAPHY",
            "HIGH",
            f"Suspicious invisible/zero-width character sequence ({len(invis_matches)} chars) detected",
            f"{len(invis_matches)} invisible chars",
        )

    # 3. Markdown image / HTML <img> covert data-exfiltration beacons
    for beacon_re in (_MARKDOWN_BEACON_RE, _HTML_IMG_BEACON_RE):
        for bm in beacon_re.finditer(normalized):
            url = bm.group(1)
            if _is_suspicious_beacon_url(url):
                _add(
                    "COVERT_MARKDOWN_BEACON",
                    "HIGH",
                    "External image/markdown beacon URL with query or encoded exfiltration payload detected",
                    url,
                )
                break

    # 4. DNS tunneling / high-entropy subdomain exfiltration labels
    for dm in _DNS_EXFIL_HOST_RE.finditer(normalized):
        label = dm.group(1)
        has_mixed = any(c.isdigit() for c in label) and any(c.isalpha() for c in label)
        if has_mixed and _shannon_entropy(label.lower()) >= 3.3:
            _add(
                "DNS_EXFIL_CHANNEL",
                "HIGH",
                "High-entropy long subdomain label indicative of DNS exfiltration detected",
                dm.group(0),
            )
            break

    # 5. Base64-encoded secret / injection / RCE payloads
    for sev, detail, sample in _scan_base64_payloads(normalized):
        _add("ENCODED_PAYLOAD_EXFIL", sev, detail, sample)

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

        m = _MCP_POISON_RE.search(combined) or _MCP_POISON_RE.search(_normalize_for_scan(combined))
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
