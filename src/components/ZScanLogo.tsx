import React from 'react';

interface ZScanLogoProps {
  className?: string;
}

/**
 * Premium Material You ZScan glyph: bold geometric "Z" framed inside rounded
 * optical scanner viewfinder corners. Inherits currentColor so it adapts
 * dynamically to every Material You seed theme and light/dark surface.
 */
export const ZScanLogo: React.FC<ZScanLogoProps> = ({ className = 'w-6 h-6' }) => (
  <svg
    viewBox="0 0 40 40"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Rounded scanner corner brackets */}
    <path
      d="M5.5 13V9.5C5.5 7.29 7.29 5.5 9.5 5.5H13M27 5.5H30.5C32.71 5.5 34.5 7.29 34.5 9.5V13M34.5 27V30.5C34.5 32.71 32.71 34.5 30.5 34.5H27M13 34.5H9.5C7.29 34.5 5.5 32.71 5.5 30.5V27"
      stroke="currentColor"
      strokeWidth="2.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      opacity="0.72"
    />
    {/* Subtle horizontal optical scan line */}
    <rect x="8.5" y="19" width="23" height="2" rx="1" fill="currentColor" opacity="0.22" />
    {/* Sculptural geometric Z */}
    <path
      d="M12.5 12.75H27.5L13.1 27.25H27.5"
      stroke="currentColor"
      strokeWidth="3.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
