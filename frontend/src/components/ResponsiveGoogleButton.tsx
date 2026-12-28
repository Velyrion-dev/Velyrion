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
  const [btnWidth, setBtnWidth] = useState<number>(260);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;

    const measure = () => {
      // Google GIS iframe renders ~20px wider than the requested button width
      const next = Math.min(320, Math.max(200, Math.floor(el.clientWidth) - 20));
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
      style={{
        width: "100%",
        maxWidth: 340,
        margin: "0 auto",
        display: "flex",
        justifyContent: "center",
        overflow: "hidden",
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
