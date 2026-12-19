import React, { useState } from 'react';
import {
  Menu,
  Plus,
  Search,
  ChevronLeft,
  X,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useLuster } from '../services/lusterStore';
import { ProductAvailability, ProductCategory } from '../types/luster';
import { EmptyState, LoadingSkeleton } from '../components/ui/FeedbackStates';

const addProductSchema = z.object({
  name: z.string().trim().min(3, 'اسم المنتج مطلوب (3 أحرف على الأقل)'),
  sku: z.string().trim().min(3, 'رمز SKU مطلوب'),
  category: z.enum(['منظفات', 'معطرات', 'أخرى']),
  description: z.string().trim().min(10, 'يرجى إدخال وصف مختصر للمنتج'),
  sizesText: z.string().trim().min(2, 'أدخل الأحجام مفصولة بفاصلة مثل: 1 لتر، 4 لتر'),
  availability: z.enum(['available', 'low_stock', 'unavailable']),
});

type AddProductFormValues = z.infer<typeof addProductSchema>;

const AVAILABILITY_META: Record<
  ProductAvailability,
  { label: string; dotColor: string; textColor: string }
> = {
  available: {
    label: 'متوفر',
    dotColor: 'bg-[#16A34A]',
    textColor: 'text-[#15803D]',
  },
  low_stock: {
    label: 'كمية محدودة',
    dotColor: 'bg-[#D97706]',
    textColor: 'text-[#B45309]',
  },
  unavailable: {
    label: 'غير متوفر',
    dotColor: 'bg-[#DC2626]',
    textColor: 'text-[#B91C1C]',
  },
};

export function ProductsScreen() {
  const { products, navigate, setDrawerOpen, addProduct, isLoading } =
    useLuster();

  const [categoryFilter, setCategoryFilter] = useState<'ALL' | ProductCategory>(
    'ALL'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [addModalOpen, setAddModalOpen] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<AddProductFormValues>({
    resolver: zodResolver(addProductSchema),
    defaultValues: {
      name: '',
      sku: '',
      category: 'منظفات',
      description: '',
      sizesText: '1 لتر، 4 لتر',
      availability: 'available',
    },
  });

  const categories: Array<{ key: 'ALL' | ProductCategory; label: string }> = [
    { key: 'ALL', label: 'الكل' },
    { key: 'منظفات', label: 'منظفات' },
    { key: 'معطرات', label: 'معطرات' },
    { key: 'أخرى', label: 'أخرى' },
  ];

  const filtered = products.filter((prod) => {
    if (categoryFilter !== 'ALL' && prod.category !== categoryFilter)
      return false;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      return (
        prod.name.toLowerCase().includes(q) ||
        prod.sku.toLowerCase().includes(q) ||
        prod.sizes.some((s) => s.toLowerCase().includes(q))
      );
    }
    return true;
  });

  const onAddProductSubmit = (data: AddProductFormValues) => {
    const parsedSizes = data.sizesText
      .split(/[،,]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const created = addProduct({
      name: data.name,
      sku: data.sku,
      category: data.category,
      description: data.description,
      sizes: parsedSizes.length > 0 ? parsedSizes : ['1 لتر'],
      availability: data.availability,
    });
    setAddModalOpen(false);
    reset();
    navigate({ screen: 'product_detail', productId: created.id });
  };

  return (
    <div className="pb-32 min-h-dvh bg-[#F7F6FC]">
      {/* Header matching Reference Screen 5 */}
      <header className="sticky top-0 z-20 bg-[#F7F6FC]/95 backdrop-blur-md px-4 pt-3 pb-2.5 border-b border-[var(--luster-border)]/70">
        <div className="flex items-center justify-between mb-3">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="القائمة"
            className="w-11 h-11 rounded-xl bg-white border border-[var(--luster-border)] flex items-center justify-center text-[#1A1625]"
          >
            <Menu className="w-5 h-5" />
          </button>

          <h1 className="text-xl font-extrabold text-[#1A1625]">
            المنتجات
          </h1>

          <button
            type="button"
            onClick={() => setAddModalOpen(true)}
            aria-label="إضافة منتج"
            className="w-11 h-11 rounded-full bg-[#6D28D9] text-white flex items-center justify-center shadow-md hover:bg-[#5B21B6] active:scale-95 transition-all"
          >
            <Plus className="w-5 h-5" />
          </button>
        </div>

        {/* Search Input */}
        <div className="relative mb-2.5">
          <Search className="w-4 h-4 text-[#8E88A1] absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث عن منتج..."
            className="w-full h-[46px] bg-white rounded-full border border-[var(--luster-border)] ps-10 pe-9 text-base text-[#1A1625] placeholder:text-[#8E88A1] focus:outline-none focus:border-[#6D28D9]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="مسح البحث"
              className="absolute end-3 top-1/2 -translate-y-1/2 text-[#8E88A1]"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Category Filters */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {categories.map((cat) => {
            const active = categoryFilter === cat.key;
            return (
              <button
                key={cat.key}
                type="button"
                onClick={() => setCategoryFilter(cat.key)}
                className={`min-h-[40px] px-4 py-1.5 rounded-full text-sm font-bold shrink-0 whitespace-nowrap transition-all ${
                  active
                    ? 'bg-[#6D28D9] text-white shadow-sm'
                    : 'bg-white text-[#4A4458] border border-[var(--luster-border)]'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Products List */}
      <main className="px-4 pt-3 space-y-3">
        {isLoading ? (
          <LoadingSkeleton rows={3} />
        ) : filtered.length === 0 ? (
          <EmptyState
            title="لا توجد منتجات مطابقة"
            description="جرّب تغيير كلمة البحث أو اختيار تصنيف آخر، أو أضف منتجاً جديداً."
            actionLabel="إعادة ضبط التصنيف"
            onAction={() => {
              setCategoryFilter('ALL');
              setSearchQuery('');
            }}
          />
        ) : (
          filtered.map((prod) => {
            const avail = AVAILABILITY_META[prod.availability];
            return (
              <button
                key={prod.id}
                type="button"
                onClick={() =>
                  navigate({ screen: 'product_detail', productId: prod.id })
                }
                className="w-full bg-white rounded-[20px] p-4 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] flex items-center justify-between gap-3 text-start hover:border-[#DDD6FE] active:scale-[0.99] transition-all"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-16 h-16 rounded-2xl bg-[#FAF9FE] border border-[var(--luster-border)] p-1.5 flex items-center justify-center shrink-0">
                    <img
                      src={prod.image}
                      alt={prod.name}
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <h2 className="text-base font-extrabold text-[#1A1625] truncate">
                      {prod.name}
                    </h2>
                    <p className="text-sm text-[#6B6580] truncate">
                      {prod.sizes.length > 1
                        ? `أحجام متعددة: ${prod.sizes.join(' · ')}`
                        : prod.sizes[0]}
                    </p>
                    <div className="inline-flex items-center gap-1.5 text-sm font-bold">
                      <span
                        className={`w-2.5 h-2.5 rounded-full ${avail.dotColor}`}
                      />
                      <span className={avail.textColor}>{avail.label}</span>
                    </div>
                  </div>
                </div>

                <ChevronLeft className="w-5 h-5 text-[#8E88A1] shrink-0" />
              </button>
            );
          })
        )}
      </main>

      {/* Add Product Bottom Sheet (React Hook Form + Zod) */}
      {addModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-[430px] bg-white rounded-t-[26px] p-5 max-h-[90dvh] overflow-y-auto shadow-2xl">
            <div className="w-10 h-1 bg-[#E5E1F2] rounded-full mx-auto mb-3" />
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-xl font-extrabold text-[#1A1625]">
                إضافة منتج جديد
              </h2>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                aria-label="إغلاق"
                className="w-10 h-10 rounded-full bg-[#F5F3FF] flex items-center justify-center text-[#5B556B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSubmit(onAddProductSubmit)}
              className="space-y-3.5"
            >
              <div>
                <label className="block text-sm font-bold text-[#1A1625] mb-1">
                  اسم المنتج
                </label>
                <input
                  type="text"
                  {...register('name')}
                  placeholder="مثال: منظف الأرضيات LUSTER"
                  className="w-full h-12 rounded-xl border border-[var(--luster-border-strong)] px-3 text-base"
                />
                {errors.name && (
                  <p className="text-sm text-[#DC2626] mt-1">
                    {errors.name.message}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-bold text-[#1A1625] mb-1">
                    رمز SKU
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    {...register('sku')}
                    placeholder="LUS-FLR-05"
                    className="w-full h-12 rounded-xl border border-[var(--luster-border-strong)] px-3 text-base"
                  />
                  {errors.sku && (
                    <p className="text-sm text-[#DC2626] mt-1">
                      {errors.sku.message}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-sm font-bold text-[#1A1625] mb-1">
                    الفئة
                  </label>
                  <select
                    {...register('category')}
                    className="w-full h-12 rounded-xl border border-[var(--luster-border-strong)] px-3 text-base bg-white"
                  >
                    <option value="منظفات">منظفات</option>
                    <option value="معطرات">معطرات</option>
                    <option value="أخرى">أخرى</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-sm font-bold text-[#1A1625] mb-1">
                  الأحجام المتاحة (افصل بفاصلة)
                </label>
                <input
                  type="text"
                  {...register('sizesText')}
                  placeholder="1 لتر، 4 لتر، 20 لتر"
                  className="w-full h-12 rounded-xl border border-[var(--luster-border-strong)] px-3 text-base"
                />
                {errors.sizesText && (
                  <p className="text-sm text-[#DC2626] mt-1">
                    {errors.sizesText.message}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-sm font-bold text-[#1A1625] mb-1">
                  حالة التوفر
                </label>
                <select
                  {...register('availability')}
                  className="w-full h-12 rounded-xl border border-[var(--luster-border-strong)] px-3 text-base bg-white"
                >
                  <option value="available">متوفر</option>
                  <option value="low_stock">كمية محدودة</option>
                  <option value="unavailable">غير متوفر</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-bold text-[#1A1625] mb-1">
                  الوصف
                </label>
                <textarea
                  rows={2}
                  {...register('description')}
                  placeholder="وصف مختصر لاستخدامات المنتج وميزاته..."
                  className="w-full rounded-xl border border-[var(--luster-border-strong)] p-3 text-base"
                />
                {errors.description && (
                  <p className="text-sm text-[#DC2626] mt-1">
                    {errors.description.message}
                  </p>
                )}
              </div>

              <p className="text-xs text-[#6B6580] bg-[#F5F3FF] p-3 rounded-xl leading-relaxed">
                بعد حفظ المنتج يمكنك ضبط أسعار مصر والسعودية (تجزئة / جملة / جملة الجملة) مباشرة من شاشة تفاصيل المنتج.
              </p>

              <button
                type="submit"
                className="w-full min-h-[50px] rounded-[14px] bg-[#6D28D9] text-white text-base font-bold hover:bg-[#5B21B6]"
              >
                حفظ المنتج ومتابعة التسعير
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
