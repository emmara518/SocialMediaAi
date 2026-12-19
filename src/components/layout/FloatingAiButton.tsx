import React from 'react';
import { Sparkles } from 'lucide-react';
import { useLuster } from '../../services/lusterStore';

export function FloatingAiButton() {
  const { route, drawerOpen, navigate } = useLuster();

  // Hide on the AI Strategist screen itself, or inside focused chat/detail bottom-action screens, or when drawer is open
  const hiddenScreens = [
    'ai_strategist',
    'strategist_report',
    'conversation_detail',
    'order_detail',
    // The settings screen is a list of cards; a floating shortcut only sits on
    // top of them.
    'settings',
  ];

  if (drawerOpen || hiddenScreens.includes(route.screen)) {
    return null;
  }

  return (
    <div className="fixed bottom-[92px] left-1/2 -translate-x-1/2 w-full max-w-[430px] pointer-events-none z-25 px-4 flex justify-end">
      <button
        type="button"
        onClick={() => navigate({ screen: 'ai_strategist' })}
        aria-label="فتح مستشار الذكاء الاصطناعي"
        className="pointer-events-auto group flex items-center gap-2 h-13 px-4 rounded-full bg-gradient-to-l from-[#5B21B6] via-[#6D28D9] to-[#7C3AED] text-white shadow-[0_8px_24px_rgba(109,40,217,0.42)] border border-white/25 hover:brightness-110 active:scale-95 transition-all"
      >
        <Sparkles className="w-5 h-5 text-[#FDE68A] shrink-0" />
        <span className="text-sm font-extrabold whitespace-nowrap">
          مستشار AI
        </span>
      </button>
    </div>
  );
}
