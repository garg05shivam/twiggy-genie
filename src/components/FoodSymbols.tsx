import React from "react";

export function DietaryMark({
  vegType,
  size = 14,
}: {
  vegType: "veg" | "egg" | "nonveg" | string;
  size?: number;
}) {
  if (vegType === "veg") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        aria-label="Vegetarian"
        className="shrink-0"
      >
        <rect
          x="1"
          y="1"
          width="14"
          height="14"
          rx="2"
          fill="none"
          stroke="#1F7A4D"
          strokeWidth="1.5"
        />
        <circle cx="8" cy="8" r="4" fill="#1F7A4D" />
      </svg>
    );
  }

  if (vegType === "egg") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        aria-label="Contains egg"
        className="shrink-0"
      >
        <rect
          x="1"
          y="1"
          width="14"
          height="14"
          rx="2"
          fill="none"
          stroke="#C88200"
          strokeWidth="1.5"
        />
        <polygon points="8,3.5 12.5,12 3.5,12" fill="#C88200" />
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      aria-label="Non-vegetarian"
      className="shrink-0"
    >
      <rect
        x="1"
        y="1"
        width="14"
        height="14"
        rx="2"
        fill="none"
        stroke="#A62626"
        strokeWidth="1.5"
      />
      <polygon points="8,3.5 12.5,12 3.5,12" fill="#A62626" />
    </svg>
  );
}

export function SpiceIndicator({ level }: { level: number }) {
  const clamped = Math.max(1, Math.min(5, level));
  return (
    <span
      className="inline-flex items-center gap-0.5"
      aria-label={`Spice level ${clamped} of 5`}
      title={`Spice ${clamped}/5`}
    >
      {[1, 2, 3, 4, 5].map((i) => (
        <span
          key={i}
          className={`inline-block h-1.5 w-1.5 rounded-full ${
            i <= clamped ? "bg-[#B42318]" : "bg-[var(--border)]"
          }`}
        />
      ))}
    </span>
  );
}
