import React, { useState } from 'react';
import { Check, Loader2, Target } from 'lucide-react';
import { dataApi } from '../../services/apiClient';

/**
 * Outcome capture: was this conversation won or lost, and if lost, why.
 * The reason is what turns "we lost chats" into a number the merchant can act on.
 */

const REASONS: Array<{ key: string; label: string }> = [
  { key: 'price', label: 'السعر' },
  { key: 'shipping_cost', label: 'الشحن' },
  { key: 'no_stock', label: 'نفاد' },
  { key: 'wrong_product', label: 'المنتج مش المطلوب' },
  { key: 'no_reply', label: 'مفيش رد' },
  { key: 'trust_payment', label: 'ثقة/دفع' },
  { key: 'found_elsewhere', label: 'لقاها بره' },
  { key: 'other', label: 'سبب تاني' },
];

export function OutcomeCard({
  conversationId,
  currentDisposition,
  currentReason,
  onSaved,
}: {
  conversationId: string;
  currentDisposition?: string | null;
  currentReason?: string | null;
  onSaved?: () => void;
}) {
  const [disposition, setDisposition] = useState<string | null>(currentDisposition ?? null);
  const [reason, setReason] = useState<string | null>(currentReason ?? null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (next: { disposition: string; lostReason?: string | null }) => {
    setSaving(true);
    setError(null);
    try {
      await dataApi.setConversationOutcome(conversationId, {
        disposition: next.disposition as 'won' | 'lost' | 'open' | 'abandoned',
        lostReason: next.lostReason ?? null,
      });
      setDisposition(next.disposition);
      setReason(next.lostReason ?? null);
      onSaved?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر الحفظ.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      data-testid="outcome-capture"
      className="bg-white rounded-[22px] p-4 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)]"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-sm font-extrabold text-[#1A1625]">نتيجة المحادثة</p>
          <p className="text-[11px] text-[#7C7591] mt-0.5">السبب هو اللي بيحوّل الخسارة لرقم</p>
        </div>
        <div className="w-9 h-9 rounded-xl bg-[#F5F3FF] text-[#5B21B6] flex items-center justify-center">
          <Target className="w-4 h-4" />
        </div>
      </div>

      <div className="grid grid-cols-3 gap-1.5 mt-2.5">
        {[
          { key: 'won', label: 'تم البيع' },
          { key: 'lost', label: 'خسرناها' },
          { key: 'open', label: 'لسه مفتوحة' },
        ].map((option) => (
          <button
            key={option.key}
            type="button"
            disabled={saving}
            onClick={() => {
              if (option.key === 'lost') {
                setDisposition('lost');
                return;
              }
              void save({ disposition: option.key });
            }}
            className={`h-10 rounded-xl text-[12px] font-bold border transition-colors ${
              disposition === option.key
                ? 'bg-[#6D28D9] text-white border-[#6D28D9]'
                : 'bg-[#FAF9FE] text-[#5B556B] border-[var(--luster-border)]'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>

      {disposition === 'lost' && (
        <div className="mt-2">
          <p className="text-[11px] font-bold text-[#524C63]">ليه خسرناها؟</p>
          <div className="flex flex-wrap gap-1.5 mt-1.5">
            {REASONS.map((option) => (
              <button
                key={option.key}
                type="button"
                disabled={saving}
                onClick={() => void save({ disposition: 'lost', lostReason: option.key })}
                className={`h-9 px-3 rounded-full text-[11px] font-bold border ${
                  reason === option.key
                    ? 'bg-[#6D28D9] text-white border-[#6D28D9]'
                    : 'bg-[#FAF9FE] text-[#5B556B] border-[var(--luster-border)]'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {saving && <Loader2 className="w-4 h-4 animate-spin text-[#6D28D9] mt-2" />}
      {!saving && reason && disposition === 'lost' && (
        <p className="text-[11px] font-bold text-[#15803D] mt-2 inline-flex items-center gap-1">
          <Check className="w-3.5 h-3.5" /> السبب محفوظ
        </p>
      )}
      {error && <p className="text-[11px] font-bold text-[#B91C1C] mt-1.5">{error}</p>}
    </section>
  );
}
