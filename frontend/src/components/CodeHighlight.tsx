"use client";

import React from "react";

interface CodeHighlightProps {
  code: string;
}

const TOKEN_REGEX =
  /(\/\/[^\n]*|#[^\n]*|"(?:\\.|[^"\\])*"(?:\s*:)?|'(?:\\.|[^'\\])*'|\b(?:from|import|const|let|var|await|async|new|return|true|false|null|True|False|None|curl)\b|\b\d+(?:\.\d+)?\b|--?[a-zA-Z-]+|https?:\/\/[^\s"'`\\]+)/g;

export default function CodeHighlight({ code }: CodeHighlightProps) {
  const lines = code.split("\n");

  return (
    <>
      {lines.map((line, lineIdx) => {
        const trimmed = line.trimStart();
        if (trimmed.startsWith("//") || trimmed.startsWith("#")) {
          return (
            <React.Fragment key={lineIdx}>
              <span className="tok-comment">{line}</span>
              {lineIdx < lines.length - 1 ? "\n" : null}
            </React.Fragment>
          );
        }

        const nodes: React.ReactNode[] = [];
        let lastIndex = 0;
        let match: RegExpExecArray | null;
        TOKEN_REGEX.lastIndex = 0;

        while ((match = TOKEN_REGEX.exec(line)) !== null) {
          if (match.index > lastIndex) {
            nodes.push(line.slice(lastIndex, match.index));
          }
          const tok = match[0];
          let cls = "tok-plain";
          if (tok.startsWith("//") || tok.startsWith("#")) {
            cls = "tok-comment";
          } else if (tok.startsWith('"') && tok.trimEnd().endsWith(":")) {
            const colonIdx = tok.lastIndexOf(":");
            nodes.push(
              <span key={`${lineIdx}-${match.index}-k`} className="tok-key">
                {tok.slice(0, colonIdx)}
              </span>
            );
            nodes.push(tok.slice(colonIdx));
            lastIndex = TOKEN_REGEX.lastIndex;
            continue;
          } else if (tok.startsWith('"') || tok.startsWith("'")) {
            cls = "tok-string";
          } else if (tok.startsWith("http://") || tok.startsWith("https://")) {
            cls = "tok-url";
          } else if (/^(?:from|import|const|let|var|await|async|new|return|curl)$/.test(tok)) {
            cls = "tok-keyword";
          } else if (/^(?:true|false|null|True|False|None)$/.test(tok)) {
            cls = "tok-bool";
          } else if (tok.startsWith("-")) {
            cls = "tok-flag";
          } else if (/^\d/.test(tok)) {
            cls = "tok-number";
          }

          nodes.push(
            <span key={`${lineIdx}-${match.index}`} className={cls}>
              {tok}
            </span>
          );
          lastIndex = TOKEN_REGEX.lastIndex;
        }

        if (lastIndex < line.length) {
          nodes.push(line.slice(lastIndex));
        }

        return (
          <React.Fragment key={lineIdx}>
            {nodes}
            {lineIdx < lines.length - 1 ? "\n" : null}
          </React.Fragment>
        );
      })}
    </>
  );
}
