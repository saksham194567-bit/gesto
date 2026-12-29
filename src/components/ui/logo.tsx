"use client";

/** Original Gesto geometric wordmark mark — pure SVG, no external branding. */
export function logoMark(props: React.SVGProps<SVGSVGElement> = {}) {
  return (
    <svg
      width="32"
      height="32"
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <defs>
        <linearGradient id="gesto-emerald" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#00E676" />
          <stop offset="100%" stopColor="#0B7A4B" />
        </linearGradient>
      </defs>
      <path d="M2 30h28a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H2a2 2 0 0 0-2 2v24a2 2 0 0 0 2 2Z" fill="#0A100D" stroke="#8CFFB0" strokeWidth="1.5" />
      <path d="M10 8h12v2H10z" fill="url(#gesto-emerald)" />
      <path d="M10 12h6v2h-6z" fill="#8CFFB0" opacity="0.6" />
      <path d="M20 12h2v2h-2z" fill="url(#gesto-emerald)" />
      <circle cx="24" cy="16" r="2" fill="#8CFFB0" />
      <path d="M8 20c0-2.2 1.8-4 4-4s4 1.8 4 4-1.8 4-4 4-4-1.8-4-4Z" fill="url(#gesto-emerald)" />
      <path d="M16 24c0-2.2 1.8-4 4-4s4 1.8 4 4-1.8 4-4 4-4-1.8-4-4Z" fill="#8CFFB0" opacity="0.5" />
    </svg>
  );
}
