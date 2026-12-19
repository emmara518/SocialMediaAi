import React from 'react';

interface BrandMarkProps {
  variant?: 'dark' | 'light';
  size?: 'sm' | 'md';
  showSubtitle?: boolean;
}

export function BrandMark({
  variant = 'dark',
  size = 'md',
  showSubtitle = true,
}: BrandMarkProps) {
  const titleColor = variant === 'light' ? 'text-white' : 'text-[#1E1633]';
  const subtitleColor =
    variant === 'light' ? 'text-white/80' : 'text-[#7C7591]';
  const titleSize = size === 'sm' ? 'text-xl' : 'text-2xl';

  return (
    <div className="inline-flex flex-col items-center select-none">
      <div className="relative inline-flex items-center">
        <span
          dir="ltr"
          className={`${titleSize} font-extrabold tracking-tight leading-none ${titleColor}`}
        >
          LUSTER
        </span>
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="-mt-3 ms-0.5 text-[#F59E0B]"
        >
          <path
            d="M12 2L14.3 9.7L22 12L14.3 14.3L12 22L9.7 14.3L2 12L9.7 9.7L12 2Z"
            fill="currentColor"
          />
        </svg>
      </div>
      {showSubtitle && (
        <span className={`text-xs font-semibold mt-1 ${subtitleColor}`}>
          مساعد المبيعات الذكي
        </span>
      )}
    </div>
  );
}
