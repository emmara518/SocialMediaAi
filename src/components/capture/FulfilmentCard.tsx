import React, { useState } from 'react';
import { Check, Loader2, Truck } from 'lucide-react';
import { dataApi } from '../../services/apiClient';
import type { MarketCode } from '../../types/luster';

/**
 * Fulfilment capture: shipping cost, what the customer paid for shipping, and
 * how the cash-on-delivery ended. Three taps, saved in one request.
 */

const COD_STATUS: Array<{ key: 'collected' | 'refused' | 'pending' | 'returned'; label: string }> = [
  { key: 'collected', label: 'اتحصّل' },
  { key: 'refused', label: 'رفض' },
  { key: 'pending', label: 'لسه' },
  { key: 'returned', label: 'رجع' },
];

export function FulfilmentCard({
  orderId,
  market,
  onSaved,
}: {
  orderId: string;
  market: MarketCode;
  onSaved?: () => void;
}) {
  const currency = market === 'SA' ? 'ر.س' : 'ج.م';
  const [codStatus, setCodStatus] = useState<'collected' | 'refused' | 'pending' | 'returned' | null>(null);
  const [shippingCost, setShippingCost] = useState('');
  const [shippingCharged, setShippingCharged] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const save = async (patch: Record<string, unknown>) => {
    setSaving(true);
    setError(null);
    try {
      await dataApi.setOrderFulfilment(orderId, patch);
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
      onSaved?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر الحفظ.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      data-testid="fulfilment-capture"
      className="bg-white rounded-[22px] p-4 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)]"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-sm font-extrabold text-[#1A1625]">الشحن والتحصيل</p>
          <p className="text-[11px] text-[#7C7591] mt-0.5">بيفرق في صافي الطلب وعجز الشحن</p>
        </div>
        <div className="w-9 h-9 rounded-xl bg-[#F5F3FF] text-[#5B21B6] flex items-center justify-center">
          <Truck className="w-4 h-4" />
        </div>
      </div>

      <p className="text-[10px] font-bold text-[#92400E] bg-[#FEF3C7] border border-[#FDE68A] rounded-full px-2 py-0.5 inline-block mt-2.5">
        افتراض: حالة التحصيل بتتسجّل يدوي من شركة الشحن
      </p>
      <p className="text-[11px] font-bold text-[#524C63] mt-2">حالة الدفع عند الاستلام</p>
      <div className="grid grid-cols-4 gap-1.5 mt-1.5">
        {COD_STATUS.map((option) => (
          <button
            key={option.key}
            type="button"
            onClick={() => {
              setCodStatus(option.key);
              void save({ paymentMethod: 'cod', codStatus: option.key });
            }}
            className={`h-10 rounded-xl text-[12px] font-bold border transition-colors ${
              codStatus === option.key
                ? 'bg-[#6D28D9] text-white border-[#6D28D9]'
                : 'bg-[#FAF9FE] text-[#5B556B] border-[var(--luster-border)]'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2 mt-3">
        <label className="block">
          <span className="text-[11px] font-bold text-[#524C63]">تكلفة الشحن ({currency})</span>
          <input
            type="number"
            inputMode="decimal"
            value={shippingCost}
            onChange={(event) => setShippingCost(event.target.value)}
            className="mt-1 w-full h-10 rounded-xl bg-[#FAF9FE] border border-[#DDD6FE] px-3 text-sm"
            dir="ltr"
          />
        </label>
        <label className="block">
          <span className="text-[11px] font-bold text-[#524C63]">المحصّل من العميل ({currency})</span>
          <input
            type="number"
            inputMode="decimal"
            value={shippingCharged}
            onChange={(event) => setShippingCharged(event.target.value)}
            className="mt-1 w-full h-10 rounded-xl bg-[#FAF9FE] border border-[#DDD6FE] px-3 text-sm"
            dir="ltr"
          />
        </label>
      </div>

      <button
        type="button"
        disabled={saving || (shippingCost === '' && shippingCharged === '')}
        onClick={() =>
          void save({
            ...(shippingCost === '' ? {} : { shippingCost: Number(shippingCost) }),
            ...(shippingCharged === '' ? {} : { shippingCharged: Number(shippingCharged) }),
          })
        }
        className="mt-2.5 w-full h-11 rounded-xl bg-[#6D28D9] text-white text-sm font-extrabold disabled:opacity-60 inline-flex items-center justify-center gap-1.5"
      >
        {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : saved ? <Check className="w-4 h-4" /> : null}
        {saved ? 'اتحفظ' : 'حفظ الشحن'}
      </button>
      {error && <p className="text-[11px] font-bold text-[#B91C1C] mt-1.5">{error}</p>}
    </section>
  );
}
