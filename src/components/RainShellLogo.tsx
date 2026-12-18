import React from "react";

interface Props {
  className?: string;
}

export const RainShellLogo: React.FC<Props> = ({ className = "h-5 w-5" }) => (
  <svg viewBox="0 0 1024 1024" fill="none" className={className} aria-label="RainShell Logo">
    <defs>
      <linearGradient id="rs-ui-bg" x1="96" y1="64" x2="928" y2="960" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#0B192C" />
        <stop offset="52%" stopColor="#0F172A" />
        <stop offset="100%" stopColor="#172554" />
      </linearGradient>
      <linearGradient id="rs-ui-chevron" x1="250" y1="310" x2="540" y2="710" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#BAE6FD" />
        <stop offset="50%" stopColor="#38BDF8" />
        <stop offset="100%" stopColor="#0284C7" />
      </linearGradient>
      <linearGradient id="rs-ui-cursor" x1="510" y1="650" x2="770" y2="700" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#6EE7B7" />
        <stop offset="100%" stopColor="#10B981" />
      </linearGradient>
    </defs>
    <rect x="48" y="48" width="928" height="928" rx="224" fill="url(#rs-ui-bg)" />
    <rect
      x="60"
      y="60"
      width="904"
      height="904"
      rx="212"
      stroke="#38BDF8"
      strokeOpacity="0.38"
      strokeWidth="16"
    />
    <line x1="628" y1="218" x2="528" y2="368" stroke="#7DD3FC" strokeWidth="38" strokeLinecap="round" opacity="0.88" />
    <line x1="752" y1="242" x2="618" y2="444" stroke="#E0F2FE" strokeWidth="38" strokeLinecap="round" opacity="0.95" />
    <line x1="824" y1="362" x2="718" y2="522" stroke="#38BDF8" strokeWidth="38" strokeLinecap="round" opacity="0.78" />
    <circle cx="576" cy="508" r="22" fill="#38BDF8" />
    <path
      d="M266 336L476 512L266 688"
      stroke="url(#rs-ui-chevron)"
      strokeWidth="84"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <line
      x1="518"
      y1="688"
      x2="758"
      y2="688"
      stroke="url(#rs-ui-cursor)"
      strokeWidth="78"
      strokeLinecap="round"
    />
  </svg>
);
