import React from 'react';
import { AlertTriangle, RefreshCw, Inbox } from 'lucide-react';

export function LoadingSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3 py-2" aria-busy="true" aria-label="جاري التحميل">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="bg-white rounded-[18px] p-4 border border-[var(--luster-border)] animate-pulse"
        >
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-full bg-[#EDE9FE]" />
            <div className="flex-1 space-y-2">
              <div className="h-3.5 w-1/3 bg-[#EDE9FE] rounded" />
              <div className="h-3 w-2/3 bg-[#F5F3FF] rounded" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="bg-white rounded-[20px] border border-[var(--luster-border)] p-8 text-center shadow-[var(--luster-shadow-card)] my-4">
      <div className="w-12 h-12 rounded-2xl bg-[#F5F3FF] text-[#6D28D9] flex items-center justify-center mx-auto mb-3">
        <Inbox className="w-6 h-6" />
      </div>
      <h3 className="text-lg font-bold text-[#1A1625] mb-1.5">{title}</h3>
      <p className="text-base text-[#6B6580] leading-relaxed mb-5">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="inline-flex items-center justify-center min-h-[46px] px-6 py-2.5 rounded-[14px] bg-[#6D28D9] text-white text-base font-bold hover:bg-[#5B21B6] active:scale-[0.98] transition-all"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function ErrorBanner({
  message,
  onRetry,
  onDismiss,
}: {
  message: string;
  onRetry?: () => void;
  onDismiss?: () => void;
}) {
  return (
    <div
      role="alert"
      className="bg-[#FEF2F2] border border-[#FECACA] rounded-[16px] p-4 flex items-start gap-3 mb-4"
    >
      <AlertTriangle className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5" />
      <div className="flex-1 text-sm text-[#991B1B]">
        <p className="font-bold text-base">تعذر إتمام العملية</p>
        <p className="text-sm mt-0.5 text-[#B91C1C] leading-relaxed">{message}</p>
      </div>
      <div className="flex items-center gap-1.5">
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="min-h-[38px] px-3 rounded-lg bg-white text-[#DC2626] border border-[#FCA5A5] text-sm font-bold inline-flex items-center gap-1"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            إعادة
          </button>
        )}
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="min-h-[38px] px-2.5 text-sm font-medium text-[#991B1B]"
          >
            إغلاق
          </button>
        )}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = 'إلغاء',
  tone = 'primary',
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-[390px] bg-white rounded-[24px] p-6 shadow-2xl border border-[var(--luster-border)] animate-in fade-in duration-150">
        <h3 className="text-xl font-extrabold text-[#1A1625] mb-2">{title}</h3>
        <p className="text-base text-[#5B556B] leading-relaxed mb-5">
          {description}
        </p>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onConfirm}
            className={`flex-1 min-h-[48px] rounded-[14px] text-base font-bold text-white transition-all active:scale-[0.98] ${
              tone === 'danger'
                ? 'bg-[#DC2626] hover:bg-[#B91C1C]'
                : 'bg-[#6D28D9] hover:bg-[#5B21B6]'
            }`}
          >
            {confirmLabel}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 min-h-[48px] rounded-[14px] text-base font-bold text-[#5B556B] bg-[#F5F3FF] hover:bg-[#EDE9FE] transition-colors"
          >
            {cancelLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
