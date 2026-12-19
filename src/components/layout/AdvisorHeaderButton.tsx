import React from 'react';
import { AdvisorRobot } from './AdvisorRobot';
import { useLuster } from '../../services/lusterStore';

/**
 * The advisor, as a 40px robot in the screen header.
 *
 * It lives in the header rather than floating over the page: a control that
 * drifts above the cards covers whatever is underneath it, and no amount of
 * bottom padding fixes the cards it passes over.
 */
export function AdvisorHeaderButton() {
  const { navigate } = useLuster();

  return (
    <button
      type="button"
      onClick={() => navigate({ screen: 'ai_strategist' })}
      aria-label="افتح محادثة المستشار الذكي"
      className="w-11 h-11 rounded-2xl bg-white border border-[var(--luster-border)] shadow-xs flex items-center justify-center hover:bg-[#F5F3FF] active:scale-95 transition-all"
    >
      <AdvisorRobot className="w-8 h-9" />
    </button>
  );
}
