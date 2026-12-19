import React from 'react';
import { AdvisorRobot } from './AdvisorRobot';
import { useLuster } from '../../services/lusterStore';

/**
 * Floating entry point to the advisor chat: a small 3D robot standing on a soft
 * pool of light. Drawn inline (see AdvisorRobot), so there is no image to
 * download. It breathes gently and stops dead when the device asks for reduced
 * motion.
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
    <div className="fixed bottom-[88px] left-1/2 -translate-x-1/2 w-full max-w-[430px] pointer-events-none z-25 px-4 flex justify-end">
      <style>{`
        @keyframes luster-robot-idle {
          0%, 100% { transform: translateY(0) }
          50% { transform: translateY(-4px) }
        }
        .luster-robot-idle { animation: luster-robot-idle 4.5s ease-in-out infinite }
        @media (prefers-reduced-motion: reduce) {
          .luster-robot-idle { animation: none }
        }
      `}</style>

      <button
        type="button"
        onClick={() => navigate({ screen: 'ai_strategist' })}
        aria-label="افتح محادثة المستشار الذكي"
        className="pointer-events-auto group relative flex items-end justify-center w-[74px] h-[82px] rounded-[22px] outline-none focus-visible:ring-4 focus-visible:ring-[#C4B5FD] active:scale-95 transition-transform"
      >
        <span
          className="absolute bottom-1 left-1/2 h-3 w-14 -translate-x-1/2 rounded-full"
          style={{ background: 'rgba(45, 12, 92, 0.22)', filter: 'blur(5px)' }}
        />
        <AdvisorRobot className="luster-robot-idle relative w-[68px] h-[76px] drop-shadow-[0_10px_16px_rgba(59,15,118,0.35)]" />
      </button>
    </div>
  );
}
