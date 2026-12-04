import React from 'react';

export default function BrandLogo({ className = 'w-7 h-7' }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      {/* Burnt Vermilion Square */}
      <rect width="64" height="64" fill="#B83700" />
      {/* Beveled Top Anvil Bar */}
      <polygon points="11,14 44,14 53,26 11,26" fill="#FFFFFF" />
      {/* Centered Vertical Stem */}
      <rect x="26" y="29" width="12" height="23" fill="#FFFFFF" />
    </svg>
  );
}
