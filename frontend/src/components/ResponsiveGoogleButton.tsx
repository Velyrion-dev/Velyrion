"use client";

import { useEffect, useRef, useState } from "react";
import { GoogleLogin } from "@react-oauth/google";

interface ResponsiveGoogleButtonProps {
  onSuccess: (credentialResponse: { credential?: string }) => void;
  onError: () => void;
  text: "signin_with" | "signup_with";
}

export default function ResponsiveGoogleButton({
  onSuccess,
  onError,
  text,
}: ResponsiveGoogleButtonProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [btnWidth, setBtnWidth] = useState<number>(280);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;

    const measure = () => {
      // Match container width exactly (outer iframe's transparent 10px margin is clipped by overflow:hidden)
      const next = Math.min(400, Math.max(200, Math.floor(el.clientWidth)));
      setBtnWidth((prev) => (prev === next ? prev : next));
    };

    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div
      ref={wrapRef}
      className="google-btn-shell"
      style={{
        width: "100%",
        minHeight: 40,
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        overflow: "hidden",
        borderRadius: 10,
      }}
    >
      <GoogleLogin
        key={btnWidth}
        onSuccess={onSuccess}
        onError={onError}
        theme="filled_black"
        size="large"
        width={String(btnWidth)}
        text={text}
        shape="rectangular"
      />
    </div>
  );
}
