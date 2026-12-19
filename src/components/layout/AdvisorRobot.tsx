import React from 'react';

/**
 * The advisor as a small 3D robot: one inline SVG, no image request.
 *
 * The volume is drawn, not painted on: a radial gradient for the head lit from
 * the top-left, a darker linear gradient for the body so the head reads as the
 * front, a rim-light stroke on the lit edge, glowing eyes, and a soft cast
 * shadow underneath. It is a character rather than a glyph, so the operator can
 * recognise the advisor at a glance.
 */
export function AdvisorRobot({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 120 132"
      className={className}
      role="img"
      aria-label="روبوت المستشار"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
          {/* head: lit from the top-left, deep violet in the shade */}
          <radialGradient id="head" cx="34%" cy="24%" r="82%">
            <stop offset="0%" stopColor="#F5F3FF"/>
            <stop offset="18%" stopColor="#DDD6FE"/>
            <stop offset="52%" stopColor="#8B5CF6"/>
            <stop offset="82%" stopColor="#5B21B6"/>
            <stop offset="100%" stopColor="#2E1065"/>
          </radialGradient>
          {/* body: a slightly darker tone so the head reads as the front */}
          <linearGradient id="body" x1="18%" y1="0%" x2="88%" y2="100%">
            <stop offset="0%" stopColor="#C4B5FD"/>
            <stop offset="45%" stopColor="#7C3AED"/>
            <stop offset="100%" stopColor="#3B0F76"/>
          </linearGradient>
          {/* visor glass */}
          <linearGradient id="visor" x1="10%" y1="0%" x2="90%" y2="100%">
            <stop offset="0%" stopColor="#1E1B4B"/>
            <stop offset="55%" stopColor="#312E81"/>
            <stop offset="100%" stopColor="#0F0A2E"/>
          </linearGradient>
          {/* warm glow inside the eyes */}
          <radialGradient id="eye" cx="50%" cy="45%" r="60%">
            <stop offset="0%" stopColor="#FFFBEB"/>
            <stop offset="55%" stopColor="#FDE68A"/>
            <stop offset="100%" stopColor="#F59E0B"/>
          </radialGradient>
          {/* the light pool the robot stands in */}
          <radialGradient id="shadow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(45,12,92,0.42)"/>
            <stop offset="70%" stopColor="rgba(45,12,92,0.16)"/>
            <stop offset="100%" stopColor="rgba(45,12,92,0)"/>
          </radialGradient>
          <linearGradient id="rim" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="rgba(255,255,255,0.85)"/>
            <stop offset="45%" stopColor="rgba(255,255,255,0)"/>
            <stop offset="100%" stopColor="rgba(196,181,253,0.55)"/>
          </linearGradient>
        </defs>
      
        {/* cast shadow on the surface */}
        <ellipse cx="60" cy="120" rx="34" ry="9" fill="url(#shadow)"/>
      
        {/* antenna */}
        <line x1="60" y1="20" x2="60" y2="9" stroke="#7C3AED" strokeWidth="3.2" strokeLinecap="round"/>
        <circle cx="60" cy="7" r="5.4" fill="url(#eye)"/>
        <circle cx="58.2" cy="5.2" r="1.6" fill="#FFFBEB" opacity="0.9"/>
      
        {/* ears / side pods */}
        <rect x="8" y="52" width="11" height="24" rx="5.5" fill="#4C1D95"/>
        <rect x="101" y="52" width="11" height="24" rx="5.5" fill="#6D28D9"/>
      
        {/* head */}
        <rect x="17" y="20" width="86" height="68" rx="26" fill="url(#head)"/>
        {/* rim light along the top-left edge */}
        <rect x="17" y="20" width="86" height="68" rx="26" fill="none" stroke="url(#rim)" strokeWidth="2"/>
      
        {/* visor */}
        <rect x="27" y="38" width="66" height="34" rx="16" fill="url(#visor)"/>
        {/* visor glass reflection */}
        <path d="M31 42 q18 -6 34 -2" stroke="rgba(255,255,255,0.35)" strokeWidth="2.4" fill="none" strokeLinecap="round"/>
        {/* eyes */}
        <circle cx="48" cy="55" r="6.4" fill="url(#eye)"/>
        <circle cx="72" cy="55" r="6.4" fill="url(#eye)"/>
        <circle cx="46.4" cy="53" r="2" fill="#FFFBEB"/>
        <circle cx="70.4" cy="53" r="2" fill="#FFFBEB"/>
      
        {/* neck */}
        <rect x="52" y="88" width="16" height="8" rx="4" fill="#3B0F76"/>
      
        {/* body */}
        <rect x="30" y="94" width="60" height="26" rx="13" fill="url(#body)"/>
        <rect x="30" y="94" width="60" height="26" rx="13" fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="1.6"/>
        {/* chest light */}
        <circle cx="60" cy="107" r="4.6" fill="#FDE68A"/>
        <circle cx="60" cy="107" r="4.6" fill="none" stroke="rgba(255,255,255,0.6)" strokeWidth="1.2"/>
      
        {/* arms */}
        <rect x="16" y="96" width="11" height="20" rx="5.5" fill="#6D28D9"/>
        <rect x="93" y="96" width="11" height="20" rx="5.5" fill="#8B5CF6"/>
      
        {/* feet */}
        <rect x="42" y="118" width="14" height="7" rx="3.5" fill="#2E1065"/>
        <rect x="64" y="118" width="14" height="7" rx="3.5" fill="#3B0F76"/>
    </svg>
  );
}
