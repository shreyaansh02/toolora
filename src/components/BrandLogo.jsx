import React from 'react';

export default function BrandLogo({ className = 'h-8 w-8' }) {
  return (
    <span
      className={`${className} aspect-square rounded-lg bg-primary-container text-on-primary inline-flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] shrink-0`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 24 24"
        className="w-[64%] h-[64%]"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <rect x="3.5" y="4" width="17" height="3.2" rx="1.1" fill="currentColor" />
        <rect x="10.4" y="8.6" width="3.2" height="11.4" rx="1.1" fill="currentColor" />
        <rect x="4" y="10.4" width="4.4" height="4.4" rx="1" fill="currentColor" fillOpacity="0.5" />
        <rect x="15.6" y="15.2" width="4.4" height="4.8" rx="1" fill="currentColor" fillOpacity="0.5" />
      </svg>
    </span>
  );
}
