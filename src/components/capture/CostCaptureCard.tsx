import React, { useEffect, useState } from 'react';
import { Check, Coins, Loader2 } from 'lucide-react';
import { dataApi } from '../../services/apiClient';
import type { MarketCode } from '../../types/luster';

/**
 * Cost capture: the number the strategist cannot compute without.
 * One field, one save. The current cost for this size/market is shown first so
 * the merchant never types blind.
 */

interface CostRow {
  market: MarketCode;
  size: string;
  unitCost: number;
  effectiveFrom: string;
}

export function CostCaptureCard({
  productId,
  size,
  market,
}: {
  productId: string;
  size: string;
  market: MarketCode;
}) {
  const [costs, setCosts] = useState<CostRow[]>([]);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    dataApi
      .listProductCosts(productId)
      .then((result) => {
        if (!cancelled) setCosts(result.costs);
      })
      .catch(() => {
        if (!cancelled) setCosts([]);
      });
    return () => {
      cancelled = true;
    };
  }, [productId]);

  const current = costs.find((cost) => cost.market === market && cost.size === size) ?? null;

  const save = async () => {
    const value = Number(draft);
    if (!Number.isFinite(value) || value <= 0) {
      setError('اكتب تكلفة أكبر من صفر.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await dataApi.setProductCost(productId, { market, size, unitCost: value });
      setCosts(result.costs);
      setDraft('');
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ التكلفة.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      data-testid="cost-capture"
      className="bg-white rounded-[22px] p-4 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)]"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-sm font-extrabold text-[#1A1625]">تكلفة الوحدة</p>
          <p className="text-[11px] text-[#7C7591] mt-0.5">
            {market === 'SA' ? 'السعودية' : 'مصر'} · {size}
          </p>
        </div>
        <div className="w-9 h-9 rounded-xl bg-[#F5F3FF] text-[#5B21B6] flex items-center justify-center">
          <Coins className="w-4 h-4" />
        </div>
      </div>

      <p className="text-[12px] text-[#524C63] mt-2">
        {current ? (
          <>
            المسجّلة حاليًا:{' '}
            <span className="font-extrabold" dir="ltr">
              {current.unitCost} {market === 'SA' ? 'ر.س' : 'ج.م'}
            </span>{' '}
            <span className="text-[10px] text-[#9A93AA]">
              (من {new Date(current.effectiveFrom).toLocaleDateString('ar-EG')})
            </span>
          </>
        ) : (
          <span className="text-[#B45309] font-bold">
            مفيش تكلفة مسجّلة للحجم ده — الهامش وسلّم الأسعار هيطلعوا «غير متاح».
          </span>
        )}
      </p>

      <div className="flex items-center gap-2 mt-2.5">
        <input
          type="number"
          inputMode="decimal"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="التكلفة"
          aria-label="تكلفة الوحدة"
          className="flex-1 h-11 rounded-xl bg-[#FAF9FE] border border-[#DDD6FE] px-3 text-sm"
          dir="ltr"
        />
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving}
          className="h-11 px-4 rounded-xl bg-[#6D28D9] text-white text-sm font-extrabold disabled:opacity-60 inline-flex items-center gap-1.5"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : saved ? <Check className="w-4 h-4" /> : null}
          {saved ? 'اتحفظت' : 'حفظ'}
        </button>
      </div>
      {error && <p className="text-[11px] font-bold text-[#B91C1C] mt-1.5">{error}</p>}
    </section>
  );
}
