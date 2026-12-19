import type { Conversation } from '../types/luster';

/**
 * Avatar styling is a presentation detail, so it is derived in the browser.
 * The classes are the same ones the design already used, which keeps them in
 * the Tailwind scan and leaves the conversation payload free of styling.
 */
const AVATAR_PALETTE = [
  'bg-[#EDE9FE] text-[#5B21B6]',
  'bg-[#FEF3C7] text-[#B45309]',
  'bg-[#DCFCE7] text-[#15803D]',
  'bg-[#E0E7FF] text-[#3730A3]',
  'bg-[#FCE7F3] text-[#9D174D]',
];

function hash(value: string): number {
  let total = 0;
  for (let i = 0; i < value.length; i += 1) {
    total = (total * 31 + value.charCodeAt(i)) % 100_000;
  }
  return total;
}

export function decorateConversation(conversation: Conversation): Conversation {
  if (conversation.avatarInitial && conversation.avatarColorClass) {
    return conversation;
  }
  const name = conversation.customerName.trim();
  return {
    ...conversation,
    avatarInitial: name.charAt(0) || '؟',
    avatarColorClass: AVATAR_PALETTE[hash(conversation.customerId) % AVATAR_PALETTE.length] ?? AVATAR_PALETTE[0],
  };
}
