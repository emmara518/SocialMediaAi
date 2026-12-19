import React from 'react';
import { Sparkles } from 'lucide-react';
import { useLuster } from '../../services/lusterStore';

/**
 * Floating 3D entry point to the advisor chat.
 *
 * The volume comes from layered radial gradients (highlight, mid tone, deep
 * shade), an inner rim light and a soft cast shadow underneath — no image file,
 * so nothing extra to download. It drifts gently, and stops dead when the
 * device asks for reduced motion.
 */
export function FloatingAiButton() {
  const { route, drawerOpen, navigate } = useLuster();

  // Hidden on the advisor screen itself, on focused detail screens whose bottom
  // action bar it would sit on, on the settings list, and while the drawer is open.
  const hiddenScreens = [
    'ai_strategist',
    'strategist_report',
    'conversation_detail',
    'order_detail',
    'settings',
  ];

  if (drawerOpen || hiddenScreens.includes(route.screen)) {
    return null;
  }

  return (
    <div className="fixed bottom-[96px] left-1/2 -translate-x-1/2 w-full max-w-[430px] pointer-events-none z-25 px-4 flex justify-end">
      <style>{`
        @keyframes luster-orb-float {
          0%, 100% { transform: translateY(0) }
          50% { transform: translateY(-5px) }
        }
        @keyframes luster-orb-sheen {
          0%, 100% { opacity: .55 }
          50% { opacity: .85 }
        }
        .luster-orb-float { animation: luster-orb-float 4.5s ease-in-out infinite }
        .luster-orb-sheen { animation: luster-orb-sheen 4.5s ease-in-out infinite }
        @media (prefers-reduced-motion: reduce) {
          .luster-orb-float, .luster-orb-sheen { animation: none }
        }
      `}</style>

      <button
        type="button"
        onClick={() => navigate({ screen: 'ai_strategist' })}
        aria-label="افتح محادثة المستشار الذكي"
        className="pointer-events-auto group relative w-16 h-16 rounded-full outline-none focus-visible:ring-4 focus-visible:ring-[#C4B5FD] active:scale-95 transition-transform"
      >
        {/* the sphere: highlight top-left, mid tone, deep shade bottom-right */}
        <span
          className="absolute inset-0 rounded-full"
          style={{
            background:
              'radial-gradient(circle at 32% 26%, #FFFFFF 0%, #DDD6FE 16%, #8B5CF6 48%, #5B21B6 78%, #3B0F76 100%)',
            boxShadow:
              'inset -7px -9px 18px rgba(24, 4, 58, 0.55), inset 6px 7px 14px rgba(255, 255, 255, 0.45), 0 14px 26px -8px rgba(59, 15, 118, 0.65)',
          }}
        />
        {/* rim light along the lower-right edge, the way a lit sphere catches it */}
        <span
          className="absolute inset-0 rounded-full"
          style={{
            background:
              'radial-gradient(circle at 74% 82%, rgba(196,181,253,0.55) 0%, rgba(196,181,253,0) 45%)',
          }}
        />
        {/* soft cast shadow on the surface below */}
        <span
          className="absolute -bottom-2 left-1/2 h-2.5 w-11 -translate-x-1/2 rounded-full"
          style={{ background: 'rgba(45, 12, 92, 0.28)', filter: 'blur(4px)' }}
        />
        <span className="luster-orb-float absolute inset-0 flex items-center justify-center">
          <Sparkles
            className="luster-orb-sheen w-6 h-6 text-[#FDE68A] drop-shadow-[0_1px_2px_rgba(59,15,118,0.9)]"
            strokeWidth={2.2}
          />
        </span>
      </button>
    </div>
  );
}
