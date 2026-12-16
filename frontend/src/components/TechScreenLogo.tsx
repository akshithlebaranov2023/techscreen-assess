import React from "react";

export const TechScreenLogo: React.FC<{ className?: string }> = ({ className = "w-6 h-6" }) => (
  <svg
    viewBox="0 0 32 32"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <rect width="32" height="32" rx="8" fill="url(#tsGrad)" />
    <path
      d="M9 11.5L13.5 16L9 20.5"
      stroke="white"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M16 20.5H23"
      stroke="#93C5FD"
      strokeWidth="2.2"
      strokeLinecap="round"
    />
    <circle cx="22.5" cy="11.5" r="2.2" fill="#34D399" />
    <defs>
      <linearGradient id="tsGrad" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
        <stop stopColor="#2563EB" />
        <stop offset="1" stopColor="#0F172A" />
      </linearGradient>
    </defs>
  </svg>
);
