"use client";

import { useRef, useState } from "react";

/**
 * A 6-digit code entry that looks like six boxes but is one real input underneath. Separate inputs
 * that move focus after each digit lose digits with phone keyboards, which keep typing into the old
 * box for a moment after focus moves; a single input has nothing to race.
 */
export default function CodeInput({
  value,
  onChange,
  onComplete,
}: {
  value: string;
  onChange: (v: string) => void;
  onComplete: (v: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(true);

  return (
    <div className="code code-single" onClick={() => input.current?.focus()}>
      <input
        ref={input}
        className="code-field"
        inputMode="numeric"
        autoComplete="one-time-code"
        aria-label="6-digit game code"
        maxLength={6}
        value={value}
        autoFocus
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(e) => {
          const clean = e.target.value.replace(/\D/g, "").slice(0, 6);
          onChange(clean);
          if (clean.length === 6) onComplete(clean);
        }}
      />
      {Array.from({ length: 6 }, (_, i) => (
        <span key={i} aria-hidden className={focused && i === Math.min(value.length, 5) ? "here" : ""}>
          {value[i] ?? ""}
        </span>
      ))}
    </div>
  );
}
