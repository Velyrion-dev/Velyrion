"""Shared Outbound URL & SSRF Guard — validates schemes, blocks private/metadata IPs, prevents DNS rebinding & redirects."""

import ipaddress
import socket
from typing import Any
from urllib.parse import urlparse, urlunparse

import httpx
from fastapi import HTTPException

_BLOCKED_NETWORKS = (
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("100.64.0.0/10"),      # CGNAT & Alibaba Cloud metadata (100.100.100.200)
    ipaddress.ip_network("127.0.0.0/8"),
    ipaddress.ip_network("169.254.0.0/16"),     # AWS/Azure/GCP link-local metadata
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
    ipaddress.ip_network("0.0.0.0/8"),
    ipaddress.ip_network("::1/128"),
    ipaddress.ip_network("fc00::/7"),
    ipaddress.ip_network("fe80::/10"),
)

_BLOCKED_HOSTNAMES = frozenset({
    "localhost",
    "localhost.localdomain",
    "metadata.google.internal",
    "metadata.goog",
    "instance-data",
})

_ALLOWED_DESCRIPTOR_SCHEMES = frozenset({"http", "https", "sse", "stdio"})


def _is_blocked_ip(ip_str: str) -> bool:
    ip = ipaddress.ip_address(ip_str)
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved or ip.is_unspecified:
        return True
    return any(ip in net for net in _BLOCKED_NETWORKS)


def validate_endpoint_descriptor(url: str, label: str = "URL") -> None:
    """
    Validate an endpoint URL stored for later discovery/dispatch (e.g. MCP servers).
    Blocks unsafe schemes, embedded credentials, metadata/loopback hostnames, and literal private IPs.
    Allows logical non-resolving descriptors (e.g. https://mcp.internal/billing) when not forwarded;
    call validate_outbound_url / safe_post before making any real network request.
    """
    parsed = urlparse(url)
    if parsed.scheme not in _ALLOWED_DESCRIPTOR_SCHEMES:
        raise HTTPException(400, f"{label} must use one of: {', '.join(sorted(_ALLOWED_DESCRIPTOR_SCHEMES))}")
    if parsed.scheme == "stdio":
        return
    if parsed.username or parsed.password:
        raise HTTPException(400, f"{label} must not contain embedded credentials")
    if not parsed.hostname:
        raise HTTPException(400, f"Invalid {label}")

    host = parsed.hostname.lower().rstrip(".")
    if host in _BLOCKED_HOSTNAMES or host.endswith(".localhost"):
        raise HTTPException(400, f"{label} points to a blocked local or metadata host")

    try:
        ipaddress.ip_address(host)
        is_literal = True
    except ValueError:
        is_literal = False

    if is_literal and _is_blocked_ip(host):
        raise HTTPException(400, f"{label} points to blocked private network")


def validate_outbound_url(url: str, label: str = "URL") -> tuple[str, int, str]:
    """
    Strictly validate an outbound HTTP(S) URL and resolve its public IP address.
    Returns (hostname, port, pinned_ip_str).
    Raises HTTPException(400) for unsafe schemes, credentials, metadata hosts,
    DNS failures, or any resolved private/loopback/link-local/CGNAT IP.
    """
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https"):
        raise HTTPException(400, f"{label} must use http or https")
    if parsed.username or parsed.password:
        raise HTTPException(400, f"{label} must not contain embedded credentials")
    if not parsed.hostname:
        raise HTTPException(400, f"Invalid {label}")

    host = parsed.hostname.lower().rstrip(".")
    if host in _BLOCKED_HOSTNAMES or host.endswith(".localhost"):
        raise HTTPException(400, f"{label} points to a blocked local or metadata host")

    port = parsed.port or (443 if parsed.scheme == "https" else 80)

    # Check literal IP first without invoking DNS
    try:
        literal = ipaddress.ip_address(host)
        if _is_blocked_ip(str(literal)):
            raise HTTPException(400, f"{label} points to blocked private network")
        return host, port, str(literal)
    except ValueError:
        pass

    try:
        resolved = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except socket.gaierror:
        raise HTTPException(400, f"Cannot resolve {label} hostname")
    except Exception:
        raise HTTPException(400, f"Invalid {label}")

    if not resolved:
        raise HTTPException(400, f"Cannot resolve {label} hostname")

    validated_ips: list[str] = []
    for _, _, _, _, addr in resolved:
        ip_str = addr[0]
        try:
            if _is_blocked_ip(ip_str):
                raise HTTPException(400, f"{label} points to blocked private network")
            validated_ips.append(ip_str)
        except ValueError:
            raise HTTPException(400, f"Invalid resolved IP for {label}")

    return host, port, validated_ips[0]


async def safe_post(
    url: str,
    *,
    json: Any = None,
    headers: dict[str, str] | None = None,
    timeout: float = 10.0,
    label: str = "URL",
) -> httpx.Response:
    """
    Perform an SSRF-safe HTTP POST pinned to a pre-validated IP with redirects disabled.
    Prevents DNS rebinding (TOCTOU) and 30x redirect hops into private/metadata networks.
    """
    host, port, pinned_ip = validate_outbound_url(url, label=label)
    parsed = urlparse(url)

    default_port = 443 if parsed.scheme == "https" else 80
    ip_host = f"[{pinned_ip}]" if ":" in pinned_ip else pinned_ip
    pinned_netloc = f"{ip_host}:{port}" if port != default_port else ip_host
    pinned_url = urlunparse((parsed.scheme, pinned_netloc, parsed.path, parsed.params, parsed.query, ""))

    req_headers = dict(headers or {})
    # Strip any caller-supplied Host override so Host always matches validated hostname
    for k in list(req_headers.keys()):
        if k.lower() == "host":
            del req_headers[k]
    req_headers["Host"] = f"{host}:{port}" if port != default_port else host

    extensions = {"sni_hostname": host} if parsed.scheme == "https" else None

    async with httpx.AsyncClient(timeout=timeout, follow_redirects=False) as client:
        req = client.build_request(
            "POST",
            pinned_url,
            json=json,
            headers=req_headers,
            extensions=extensions,
        )
        return await client.send(req)
