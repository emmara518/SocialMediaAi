import React, { useState } from 'react';
import { ArrowRight, Check, Edit2, Tag } from 'lucide-react';
import { useLuster } from '../services/lusterStore';
import { CostCaptureCard } from '../components/capture/CostCaptureCard';
import { MarketCode, PricingTier, ProductAvailability } from '../types/luster';
import {
  MARKET_META,
  PRICING_TIER_META,
  formatCurrency,
  resolveUnitPrice,
} from '../services/pricingService';

export function ProductDetailScreen({ productId }: { productId: string }) {
  const {
    products,
    priceMatrices,
    goBack,
    updateProductPrice,
    updateProductAvailability,
  } = useLuster();

  const product = products.find((p) => p.id === productId);
  const [selectedSize, setSelectedSize] = useState(product?.sizes[0] ?? '');
  const [selectedMarket, setSelectedMarket] = useState<MarketCode>('EG');
  const [editingTier, setEditingTier] = useState<PricingTier | null>(null);
  const [priceDraft, setPriceDraft] = useState('');
  const [priceError, setPriceError] = useState<string | null>(null);

  if (!product) {
    return (
      <div className="p-6 text-center">
        <p className="text-sm font-bold text-[#1A1625] mb-3">
          المنتج غير موجود
        </p>
        <button
          type="button"
          onClick={goBack}
          className="px-4 py-2 rounded-xl bg-[#6D28D9] text-white text-sm font-bold"
        >
          العودة للمنتجات
        </button>
      </div>
    );
  }

  const activeSize = product.sizes.includes(selectedSize)
    ? selectedSize
    : product.sizes[0];
  const marketMeta = MARKET_META[selectedMarket];

  const handleStartEdit = (tier: PricingTier) => {
    const current = resolveUnitPrice(
      priceMatrices,
      product.id,
      activeSize,
      selectedMarket,
      tier
    );
    setEditingTier(tier);
    setPriceDraft(current !== null ? String(current) : '');
    setPriceError(null);
  };

  const handleSavePrice = (tier: PricingTier) => {
    const parsed = Number(priceDraft);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setPriceError('يرجى إدخال سعر صحيح أكبر من 0');
      return;
    }
    updateProductPrice(product.id, activeSize, selectedMarket, tier, parsed);
    setEditingTier(null);
    setPriceError(null);
  };

  return (
    <div className="min-h-dvh bg-[#F7F6FC] pb-44">
      <header className="sticky top-0 z-20 bg-[#F7F6FC]/95 backdrop-blur-md px-4 py-3 flex items-center justify-between border-b border-[var(--luster-border)]/70">
        <button
          type="button"
          onClick={goBack}
          aria-label="رجوع"
          className="w-11 h-11 rounded-full bg-white border border-[var(--luster-border)] flex items-center justify-center text-[#1A1625]"
        >
          <ArrowRight className="w-5 h-5" />
        </button>
        <h1 className="text-xl font-extrabold text-[#1A1625]">
          تفاصيل المنتج
        </h1>
        <div className="w-11" />
      </header>

      <main className="px-4 pt-3 space-y-4">
        {/* Product Showcase Card */}
        <section className="bg-white rounded-[22px] p-5 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] text-center">
          <div className="w-36 h-36 mx-auto rounded-2xl bg-[#FAF9FE] p-3 flex items-center justify-center mb-3">
            <img
              src={product.image}
              alt={product.name}
              className="w-full h-full object-contain"
            />
          </div>
          <p
            dir="ltr"
            className="text-xs font-bold text-[#8E88A1] tabular-nums"
          >
            {product.sku}
          </p>
          <h2 className="text-2xl font-extrabold text-[#1A1625] mt-1">
            {product.name}
          </h2>
          <p className="text-sm font-bold text-[#6D28D9] mt-1">
            {product.category}
          </p>
          <p className="text-sm text-[#5B556B] leading-relaxed mt-2.5">
            {product.description}
          </p>

          {/* Availability Toggle */}
          <div className="grid grid-cols-3 gap-2 mt-4 pt-3.5 border-t border-[var(--luster-border)]">
            {(
              [
                { key: 'available', label: 'متوفر' },
                { key: 'low_stock', label: 'كمية محدودة' },
                { key: 'unavailable', label: 'غير متوفر' },
              ] as Array<{ key: ProductAvailability; label: string }>
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => updateProductAvailability(product.id, opt.key)}
                className={`min-h-[42px] rounded-xl text-sm font-bold border transition-colors ${
                  product.availability === opt.key
                    ? 'bg-[#6D28D9] text-white border-[#6D28D9]'
                    : 'bg-[#FAF9FE] text-[#5B556B] border-[var(--luster-border)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </section>

        {/* Size & Market Pricing Selector */}
        <section className="bg-white rounded-[22px] p-4 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-extrabold text-[#1A1625] flex items-center gap-1.5">
              <Tag className="w-4 h-4 text-[#6D28D9]" />
              <span>مصفوفة الأسعار المعتمدة</span>
            </h3>
          </div>

          {/* Size Selector */}
          <div>
            <p className="text-sm font-bold text-[#6B6580] mb-2">
              اختر الحجم:
            </p>
            <div className="flex items-center gap-2 flex-wrap">
              {product.sizes.map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => {
                    setSelectedSize(sz);
                    setEditingTier(null);
                  }}
                  className={`min-h-[42px] px-4 rounded-full text-sm font-bold border transition-colors ${
                    activeSize === sz
                      ? 'bg-[#6D28D9] text-white border-[#6D28D9]'
                      : 'bg-white text-[#4A4458] border-[var(--luster-border)]'
                  }`}
                >
                  {sz}
                </button>
              ))}
            </div>
          </div>

          {/* Market Toggle: Egypt vs Saudi Arabia */}
          <div>
            <p className="text-sm font-bold text-[#6B6580] mb-2">السوق:</p>
            <div className="grid grid-cols-2 gap-2 p-1 bg-[#F5F3FF] rounded-2xl">
              {(['EG', 'SA'] as const).map((mkt) => (
                <button
                  key={mkt}
                  type="button"
                  onClick={() => {
                    setSelectedMarket(mkt);
                    setEditingTier(null);
                  }}
                  className={`min-h-[44px] rounded-xl text-sm font-extrabold transition-all ${
                    selectedMarket === mkt
                      ? 'bg-white text-[#6D28D9] shadow-xs'
                      : 'text-[#5B556B]'
                  }`}
                >
                  {MARKET_META[mkt].flag} {MARKET_META[mkt].label} (
                  {MARKET_META[mkt].currencySymbol})
                </button>
              ))}
            </div>
          </div>

          {/* Tiers: Retail, Wholesale, Bulk Wholesale */}
          <div className="space-y-2.5 pt-1">
            {(['retail', 'wholesale', 'bulk_wholesale'] as const).map(
              (tier) => {
                const resolved = resolveUnitPrice(
                  priceMatrices,
                  product.id,
                  activeSize,
                  selectedMarket,
                  tier
                );
                const isEditing = editingTier === tier;

                return (
                  <div
                    key={tier}
                    className="p-4 rounded-[16px] bg-[#FAF9FE] border border-[var(--luster-border)]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-base font-extrabold text-[#1A1625]">
                          {PRICING_TIER_META[tier].label}
                        </p>
                        <p className="text-xs text-[#6B6580] mt-0.5">
                          {PRICING_TIER_META[tier].description}
                        </p>
                      </div>

                      {!isEditing ? (
                        <div className="flex items-center gap-2">
                          <span className="text-base font-extrabold text-[#6D28D9] tabular-nums">
                            {formatCurrency(resolved, selectedMarket)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleStartEdit(tier)}
                            aria-label={`تعديل سعر ${PRICING_TIER_META[tier].label}`}
                            className="w-10 h-10 rounded-xl bg-white border border-[var(--luster-border)] flex items-center justify-center text-[#5B556B] hover:text-[#6D28D9]"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            value={priceDraft}
                            onChange={(e) => setPriceDraft(e.target.value)}
                            placeholder={marketMeta.currencySymbol}
                            className="w-24 h-10 rounded-lg border border-[#6D28D9] px-2 text-base font-bold tabular-nums bg-white"
                          />
                          <button
                            type="button"
                            onClick={() => handleSavePrice(tier)}
                            aria-label="حفظ السعر"
                            className="w-10 h-10 rounded-lg bg-[#6D28D9] text-white flex items-center justify-center"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>

                    {isEditing && priceError && (
                      <p className="text-sm text-[#DC2626] mt-1.5">
                        {priceError}
                      </p>
                    )}
                  </div>
                );
              }
            )}
          </div>
        </section>

        <CostCaptureCard productId={product.id} size={activeSize} market={selectedMarket} />
      </main>
    </div>
  );
}
