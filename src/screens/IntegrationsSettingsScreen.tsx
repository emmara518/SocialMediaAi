import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Menu,
  ShieldCheck,
  RefreshCw,
  Facebook,
  Instagram,
  MessageCircle,
  Link2,
  Copy,
  Check,
  LogOut,
  Send,
  ExternalLink,
  Radio,
  Users,
  Megaphone,
  ChevronLeft,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useLuster } from '../services/lusterStore';
import {
  MetaIntegrationsStatus,
  disconnectMetaAccount,
  fetchMetaAuthorizeUrl,
  fetchMetaIntegrationsStatus,
  isTrustedOAuthOrigin,
  selectMetaChannel,
  sendMetaTestMessage,
} from '../services/metaIntegrationsService';
import { ErrorBanner, LoadingSkeleton } from '../components/ui/FeedbackStates';

const testMessageSchema = z.object({
  channel: z.enum(['whatsapp', 'facebook', 'instagram']),
  recipientId: z.string().trim().min(3, 'أدخل رقم الهاتف الدولي أو معرف المستلم'),
  message: z.string().trim().min(2, 'اكتب نص الرسالة التجريبية'),
});

type TestMessageValues = z.infer<typeof testMessageSchema>;

export function IntegrationsSettingsScreen() {
  const { settings, updateSettings, setDrawerOpen, navigate } = useLuster();

  const [status, setStatus] = useState<MetaIntegrationsStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [sendingTest, setSendingTest] = useState(false);

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<TestMessageValues>({
    resolver: zodResolver(testMessageSchema),
    defaultValues: {
      channel: 'whatsapp',
      recipientId: '',
      message: 'مرحباً! هذه رسالة اختبار من نظام مبيعات LUSTER.',
    },
  });

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  const loadStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const next = await fetchMetaIntegrationsStatus();
      setStatus(next);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'تعذر تحميل حالة التكاملات.'
      );
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      if (!popupRef.current || event.source !== popupRef.current) return;

      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setError(null);
        setSuccessNotice('تم ربط حساب Meta وجلب الصفحات والقنوات بنجاح.');
        loadStatus();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setError(event.data.error || 'تعذر إتمام الربط مع Meta.');
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [loadStatus]);

  const handleConnectMeta = async () => {
    setError(null);
    setSuccessNotice(null);
    setConnecting(true);

    try {
      const authUrl = await fetchMetaAuthorizeUrl();
      const popup = window.open(
        authUrl,
        'meta_oauth_popup',
        'width=600,height=700'
      );

      if (!popup) {
        setConnecting(false);
        setError(
          'تم حظر النافذة المنبثقة من المتصفح. يرجى السماح بالنوافذ المنبثقة لهذا الموقع وإعادة المحاولة.'
        );
        return;
      }

      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        try {
          const next = await fetchMetaIntegrationsStatus();
          setStatus(next);
          if (next.metaConnected) {
            setSuccessNotice('تم ربط حساب Meta بنجاح.');
          }
        } catch {
          // Ignore status recheck error on manual popup close
        }
      }, 500);
    } catch (err: unknown) {
      setConnecting(false);
      setError(
        err instanceof Error ? err.message : 'تعذر بدء الربط مع Meta.'
      );
    }
  };

  const handleDisconnect = async () => {
    setError(null);
    setSuccessNotice(null);
    try {
      await disconnectMetaAccount();
      setSuccessNotice('تم فصل حساب Meta بنجاح.');
      await loadStatus();
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'تعذر فصل الاتصال.'
      );
    }
  };

  const handleSelectPage = async (pageId: string) => {
    setError(null);
    try {
      await selectMetaChannel({ pageId });
      await loadStatus();
      setSuccessNotice('تم تحديث صفحة فيسبوك وحساب إنستجرام النشط.');
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'تعذر تحديث الصفحة المختارة.'
      );
    }
  };

  const handleSelectWhatsApp = async (whatsappPhoneId: string) => {
    setError(null);
    try {
      await selectMetaChannel({ whatsappPhoneId });
      await loadStatus();
      setSuccessNotice('تم تحديث رقم واتساب الأعمال النشط.');
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'تعذر تحديث رقم واتساب.'
      );
    }
  };

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(key);
      window.setTimeout(() => setCopiedField(null), 2000);
    } catch {
      // Ignore clipboard permission denial
    }
  };

  const onTestMessageSubmit = async (values: TestMessageValues) => {
    setSendingTest(true);
    setError(null);
    setSuccessNotice(null);
    try {
      const result = await sendMetaTestMessage(values);
      setSuccessNotice(
        `تم إرسال الرسالة بنجاح عبر ${
          values.channel === 'whatsapp'
            ? 'واتساب'
            : values.channel === 'instagram'
            ? 'إنستجرام'
            : 'فيسبوك'
        }${result.messageId ? ` (${result.messageId})` : ''}.`
      );
      reset({
        channel: values.channel,
        recipientId: values.recipientId,
        message: '',
      });
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'تعذر إرسال الرسالة.'
      );
    } finally {
      setSendingTest(false);
    }
  };

  const callbackUrl = `${window.location.origin}/auth/callback`;
  const webhookUrl = `${window.location.origin}/api/webhooks/meta`;

  const selectedPage = status?.pages.find(
    (p) => p.id === status.selectedPageId
  );
  const linkedInstagram = selectedPage?.instagramAccount ?? null;

  return (
    <div className="pb-32 min-h-dvh bg-[#F7F6FC]">
      <header className="sticky top-0 z-20 bg-[#F7F6FC]/95 backdrop-blur-md px-4 py-3 flex items-center justify-between border-b border-[var(--luster-border)]/70">
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-label="القائمة"
          className="w-11 h-11 rounded-2xl bg-white border border-[var(--luster-border)] flex items-center justify-center text-[#1A1625]"
        >
          <Menu className="w-5 h-5" />
        </button>

        <h1 className="text-lg font-extrabold text-[#1A1625]">
          الإعدادات والتكاملات
        </h1>

        <button
          type="button"
          onClick={loadStatus}
          aria-label="تحديث حالة التكاملات"
          className="w-11 h-11 rounded-2xl bg-white border border-[var(--luster-border)] flex items-center justify-center text-[#5B556B]"
        >
          <RefreshCw
            className={`w-5 h-5 ${loadingStatus ? 'animate-spin' : ''}`}
          />
        </button>
      </header>

      <main className="px-4 pt-3 space-y-4">
        {error && (
          <ErrorBanner
            message={error}
            onDismiss={() => setError(null)}
            onRetry={loadStatus}
          />
        )}

        {successNotice && (
          <div className="rounded-[16px] bg-[#DCFCE7] border border-[#BBF7D0] px-4 py-3 text-sm font-bold text-[#15803D]">
            {successNotice}
          </div>
        )}

        {loadingStatus && !status ? (
          <LoadingSkeleton rows={4} />
        ) : (
          <>
            {/* Meta Business OAuth Connection Hero Card */}
            <section className="rounded-[22px] bg-gradient-to-l from-[#5B21B6] via-[#6D28D9] to-[#8B5CF6] p-5 text-white shadow-[var(--luster-shadow-hero)] space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-bold text-white/85">
                    تكامل قنوات Meta الموحد
                  </p>
                  <h2 className="text-lg font-extrabold mt-0.5">
                    فيسبوك · إنستجرام · واتساب
                  </h2>
                </div>
                <span
                  className={`px-3 py-1 rounded-full text-xs font-extrabold shrink-0 whitespace-nowrap ${
                    status?.metaConnected
                      ? 'bg-[#DCFCE7] text-[#15803D]'
                      : 'bg-white/20 text-white'
                  }`}
                >
                  {status?.metaConnected ? 'متصل عبر Meta' : 'غير متصل'}
                </span>
              </div>

              <p className="text-sm text-white/95 leading-relaxed">
                اربط حساب Meta Business لاستيراد صفحات وجروبات فيسبوك وحسابات
                إنستجرام وأرقام واتساب الأعمال والرد على التعليقات والنشر من داخل
                LUSTER.
              </p>

              {!status?.metaConnected ? (
                <button
                  type="button"
                  onClick={handleConnectMeta}
                  disabled={connecting}
                  className="w-full min-h-[48px] rounded-[14px] bg-white text-[#5B21B6] text-base font-extrabold flex items-center justify-center gap-2 hover:bg-[#FAF8FF] active:scale-[0.98] transition-all"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>
                    {connecting
                      ? 'جاري الفتح للربط...'
                      : 'ربط حساب Meta (فيسبوك وانستجرام وواتساب)'}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleDisconnect}
                  className="w-full min-h-[46px] rounded-[14px] bg-white/15 border border-white/30 text-white text-sm font-extrabold flex items-center justify-center gap-2 hover:bg-white/25 transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                  <span>فصل حساب Meta</span>
                </button>
              )}
            </section>

            {/* Quick Shortcut to Comments & Publishing */}
            <button
              type="button"
              onClick={() => navigate({ screen: 'social_hub' })}
              className="w-full min-h-[68px] bg-white rounded-[20px] px-4 py-3.5 border border-[#DDD6FE] shadow-[var(--luster-shadow-card)] flex items-center justify-between gap-3 hover:bg-[#FAF8FF] active:scale-[0.99] transition-all"
            >
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-[#EDE9FE] text-[#6D28D9] flex items-center justify-center shrink-0">
                  <Megaphone className="w-5 h-5" />
                </div>
                <div className="text-start">
                  <p className="text-base font-extrabold text-[#1A1625]">
                    التعليقات ونشر البوستات
                  </p>
                  <p className="text-xs text-[#6B6580] mt-0.5 leading-relaxed">
                    الرد على تعليقات فيسبوك وإنستجرام والنشر في الصفحة والجروبات
                  </p>
                </div>
              </div>
              <ChevronLeft className="w-5 h-5 text-[#6D28D9] shrink-0" />
            </button>

            {/* Facebook Pages Card */}
            <section className="bg-white rounded-[20px] p-4 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-11 h-11 rounded-xl bg-[#EFF6FF] text-[#1877F2] flex items-center justify-center shrink-0">
                    <Facebook className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-extrabold text-[#1A1625]">
                      صفحات فيسبوك (Facebook Pages)
                    </h3>
                    <p className="text-xs text-[#6B6580]">
                      رسائل الماسنجر، التعليقات، ونشر البوستات
                    </p>
                  </div>
                </div>
                <span
                  className={`px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap ${
                    status && status.pages.length > 0
                      ? 'bg-[#DCFCE7] text-[#15803D]'
                      : 'bg-[#F3F4F6] text-[#6B7280]'
                  }`}
                >
                  {status && status.pages.length > 0
                    ? `${status.pages.length} صفحة`
                    : 'غير مربوط'}
                </span>
              </div>

              {status && status.pages.length > 0 ? (
                <div className="space-y-2">
                  <label className="block text-sm font-bold text-[#5B556B]">
                    الصفحة النشطة لاستقبال المحادثات والنشر:
                  </label>
                  <select
                    value={status.selectedPageId ?? ''}
                    onChange={(e) => handleSelectPage(e.target.value)}
                    className="w-full h-12 rounded-xl border border-[var(--luster-border-strong)] px-3 text-base bg-[#FAF9FE]"
                  >
                    {status.pages.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.id})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <p className="text-sm text-[#6B6580] bg-[#FAF9FE] p-3.5 rounded-xl border border-[var(--luster-border)] leading-relaxed">
                  اضغط «ربط حساب Meta» أعلاه لمنح صلاحية صفحات فيسبوك واختيار صفحة
                  LUSTER الرسمية.
                </p>
              )}
            </section>

            {/* Facebook Groups Card */}
            <section className="bg-white rounded-[20px] p-4 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-11 h-11 rounded-xl bg-[#EEF2FF] text-[#4F46E5] flex items-center justify-center shrink-0">
                    <Users className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-extrabold text-[#1A1625]">
                      جروبات فيسبوك المتاحة للنشر
                    </h3>
                    <p className="text-xs text-[#6B6580]">
                      المجموعات التي يديرها حسابك لنشر العروض
                    </p>
                  </div>
                </div>
                <span
                  className={`px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap ${
                    status && status.groups && status.groups.length > 0
                      ? 'bg-[#DCFCE7] text-[#15803D]'
                      : 'bg-[#F3F4F6] text-[#6B7280]'
                  }`}
                >
                  {status && status.groups && status.groups.length > 0
                    ? `${status.groups.length} جروب`
                    : 'غير متاح'}
                </span>
              </div>

              {status && status.groups && status.groups.length > 0 ? (
                <div className="space-y-2">
                  {status.groups.map((grp) => (
                    <div
                      key={grp.id}
                      className="p-3 rounded-xl bg-[#FAF9FE] border border-[var(--luster-border)] flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-extrabold text-[#1A1625] truncate">
                          {grp.name}
                        </p>
                        <p dir="ltr" className="text-xs text-[#6B6580]">
                          ID: {grp.id}
                        </p>
                      </div>
                      <span className="px-2.5 py-1 rounded-full bg-[#EDE9FE] text-[#5B21B6] text-xs font-bold whitespace-nowrap">
                        {grp.administrator ? 'مسؤول' : grp.privacy || 'جروب'}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-[#6B6580] bg-[#FAF9FE] p-3.5 rounded-xl border border-[var(--luster-border)] leading-relaxed">
                  عند ربط Meta مع صلاحيات الجروبات ستظهر الجروبات المدارة هنا
                  تلقائياً، كما يمكنك إضافة معرّف أي جروب يدوياً من شاشة النشر.
                </p>
              )}
            </section>

            {/* Instagram Business Card */}
            <section className="bg-white rounded-[20px] p-4 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-11 h-11 rounded-xl bg-[#FDF2F8] text-[#E1306C] flex items-center justify-center shrink-0">
                    <Instagram className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-extrabold text-[#1A1625]">
                      إنستجرام للأعمال (Instagram DM)
                    </h3>
                    <p className="text-xs text-[#6B6580]">
                      رسائل الدايركت، التعليقات، والنشر
                    </p>
                  </div>
                </div>
                <span
                  className={`px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap ${
                    linkedInstagram
                      ? 'bg-[#DCFCE7] text-[#15803D]'
                      : 'bg-[#F3F4F6] text-[#6B7280]'
                  }`}
                >
                  {linkedInstagram ? 'متصل' : 'غير مربوط'}
                </span>
              </div>

              {linkedInstagram ? (
                <div className="p-3.5 rounded-xl bg-[#FAF9FE] border border-[var(--luster-border)] flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-extrabold text-[#1A1625]">
                      {linkedInstagram.name || 'حساب إنستجرام مرتبط'}
                    </p>
                    <p dir="ltr" className="text-sm text-[#6D28D9] font-bold">
                      @{linkedInstagram.username || linkedInstagram.id}
                    </p>
                  </div>
                  <span className="text-xs font-bold text-[#15803D]">
                    مربوط بصفحة {selectedPage?.name}
                  </span>
                </div>
              ) : (
                <p className="text-sm text-[#6B6580] bg-[#FAF9FE] p-3.5 rounded-xl border border-[var(--luster-border)] leading-relaxed">
                  يظهر حساب إنستجرام للأعمال تلقائياً عند ربط صفحة فيسبوك المتصلة
                  به في Meta Business Suite.
                </p>
              )}
            </section>

            {/* WhatsApp Business Cloud API Card */}
            <section className="bg-white rounded-[20px] p-4 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-11 h-11 rounded-xl bg-[#ECFDF5] text-[#16A34A] flex items-center justify-center shrink-0">
                    <MessageCircle className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-extrabold text-[#1A1625]">
                      واتساب للأعمال (Cloud API)
                    </h3>
                    <p className="text-xs text-[#6B6580]">
                      استقبال وإرسال طلبات مصر والسعودية
                    </p>
                  </div>
                </div>
                <span
                  className={`px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap ${
                    status?.whatsappConnected
                      ? 'bg-[#DCFCE7] text-[#15803D]'
                      : 'bg-[#FEF3C7] text-[#B45309]'
                  }`}
                >
                  {status?.whatsappConnected ? 'متصل' : 'بانتظار الإعداد'}
                </span>
              </div>

              {status && status.whatsappNumbers.length > 0 ? (
                <div className="space-y-2">
                  <label className="block text-sm font-bold text-[#5B556B]">
                    رقم واتساب النشط:
                  </label>
                  <select
                    value={status.selectedWhatsAppPhoneId ?? ''}
                    onChange={(e) => handleSelectWhatsApp(e.target.value)}
                    className="w-full h-12 rounded-xl border border-[var(--luster-border-strong)] px-3 text-base bg-[#FAF9FE]"
                  >
                    {status.whatsappNumbers.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.displayPhoneNumber}
                        {w.verifiedName ? ` — ${w.verifiedName}` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <p className="text-sm text-[#6B6580] bg-[#FAF9FE] p-3.5 rounded-xl border border-[var(--luster-border)] leading-relaxed">
                  اربط حساب Meta OAuth أو أضف WHATSAPP_PHONE_NUMBER_ID و
                  WHATSAPP_ACCESS_TOKEN في إعدادات الأسرار لتفعيل الإرسال الفوري.
                </p>
              )}
            </section>

            {/* Outbound Channel Test Sender */}
            {(status?.metaConnected || status?.whatsappConnected) && (
              <section className="bg-white rounded-[20px] p-4 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] space-y-3">
                <h3 className="text-base font-extrabold text-[#1A1625] flex items-center gap-1.5">
                  <Send className="w-4 h-4 text-[#6D28D9]" />
                  <span>إرسال رسالة تجريبية عبر القناة</span>
                </h3>
                <form
                  onSubmit={handleSubmit(onTestMessageSubmit)}
                  className="space-y-3"
                >
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      {...register('channel')}
                      className="h-11 rounded-xl border border-[var(--luster-border-strong)] px-3 text-sm font-bold bg-white"
                    >
                      <option value="whatsapp">واتساب</option>
                      <option value="facebook">صفحة فيسبوك</option>
                      <option value="instagram">إنستجرام</option>
                    </select>
                    <input
                      type="text"
                      dir="ltr"
                      {...register('recipientId')}
                      placeholder="201001234567 / PSID"
                      className="h-11 rounded-xl border border-[var(--luster-border-strong)] px-3 text-sm"
                    />
                  </div>
                  {errors.recipientId && (
                    <p className="text-sm text-[#DC2626]">
                      {errors.recipientId.message}
                    </p>
                  )}

                  <input
                    type="text"
                    {...register('message')}
                    placeholder="نص الرسالة التجريبية..."
                    className="w-full h-11 rounded-xl border border-[var(--luster-border-strong)] px-3 text-sm"
                  />
                  {errors.message && (
                    <p className="text-sm text-[#DC2626]">
                      {errors.message.message}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={sendingTest}
                    className="w-full min-h-[46px] rounded-xl bg-[#6D28D9] text-white text-sm font-extrabold hover:bg-[#5B21B6]"
                  >
                    {sendingTest ? 'جاري الإرسال...' : 'إرسال الرسالة الآن'}
                  </button>
                </form>
              </section>
            )}

            {/* Developer Endpoints for Meta App Dashboard */}
            <section className="bg-white rounded-[20px] p-4 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] space-y-3">
              <div className="flex items-center gap-2">
                <Link2 className="w-4 h-4 text-[#6D28D9]" />
                <h3 className="text-base font-extrabold text-[#1A1625]">
                  روابط الربط في لوحة مطوري Meta
                </h3>
              </div>

              <div className="space-y-2.5">
                <div className="p-3 rounded-xl bg-[#FAF9FE] border border-[var(--luster-border)] space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#5B556B]">
                      OAuth Redirect URI
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy('callback', callbackUrl)}
                      className="text-xs font-bold text-[#6D28D9] inline-flex items-center gap-1"
                    >
                      {copiedField === 'callback' ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>تم النسخ</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>نسخ</span>
                        </>
                      )}
                    </button>
                  </div>
                  <p
                    dir="ltr"
                    className="text-xs font-mono text-[#1A1625] break-all"
                  >
                    {callbackUrl}
                  </p>
                </div>

                <div className="p-3 rounded-xl bg-[#FAF9FE] border border-[var(--luster-border)] space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#5B556B]">
                      Meta Webhook URL (FB / IG / WA)
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy('webhook', webhookUrl)}
                      className="text-xs font-bold text-[#6D28D9] inline-flex items-center gap-1"
                    >
                      {copiedField === 'webhook' ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>تم النسخ</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>نسخ</span>
                        </>
                      )}
                    </button>
                  </div>
                  <p
                    dir="ltr"
                    className="text-xs font-mono text-[#1A1625] break-all"
                  >
                    {webhookUrl}
                  </p>
                </div>
              </div>
            </section>

            {/* Live Incoming Webhook Events */}
            <section className="bg-white rounded-[20px] p-4 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-extrabold text-[#1A1625] flex items-center gap-1.5">
                  <Radio className="w-4 h-4 text-[#6D28D9]" />
                  <span>الرسائل الواردة عبر Webhook</span>
                </h3>
                <button
                  type="button"
                  onClick={loadStatus}
                  className="text-sm font-bold text-[#6D28D9]"
                >
                  تحديث
                </button>
              </div>

              {status && status.recentWebhookEvents.length > 0 ? (
                <div className="divide-y divide-[var(--luster-border)]">
                  {status.recentWebhookEvents.slice(0, 5).map((evt) => (
                    <div key={evt.id} className="py-3 space-y-1">
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-bold text-[#1A1625]">
                          {evt.senderName} ·{' '}
                          <span className="text-[#6D28D9]">
                            {evt.channel === 'whatsapp'
                              ? 'واتساب'
                              : evt.channel === 'instagram'
                              ? 'إنستجرام'
                              : 'فيسبوك'}
                          </span>
                        </span>
                        <span className="text-xs text-[#8E88A1] tabular-nums">
                          {evt.timestamp}
                        </span>
                      </div>
                      <p className="text-sm text-[#5B556B]">{evt.text}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-[#6B6580] leading-relaxed">
                  لم تصل رسائل حية عبر Webhook بعد. عند تفعيل Webhook في Meta
                  ستظهر الرسائل الواردة هنا فوراً.
                </p>
              )}
            </section>

            {/* AI & Approval Policy Rules */}
            <section className="bg-white rounded-[20px] p-4 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] space-y-4">
              <h3 className="text-base font-extrabold text-[#1A1625]">
                قواعد التشغيل والذكاء الاصطناعي
              </h3>

              <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
                <div>
                  <p className="text-base font-bold text-[#1A1625]">
                    الرد الآلي للمساعد الذكي
                  </p>
                  <p className="text-sm text-[#6B6580]">
                    يتوقف تلقائياً بمجرد استلام الموظف للمحادثة
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.aiAutoReplyEnabled}
                  onChange={(e) =>
                    updateSettings({ aiAutoReplyEnabled: e.target.checked })
                  }
                  className="w-5 h-5 accent-[#6D28D9]"
                />
              </label>

              <div className="pt-3 border-t border-[var(--luster-border)] flex items-start justify-between gap-3">
                <div>
                  <p className="text-base font-bold text-[#1A1625] flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-[#16A34A]" />
                    <span>إلزامية اعتماد المالك للطلبات</span>
                  </p>
                  <p className="text-sm text-[#6B6580] mt-0.5 leading-relaxed">
                    مفعلة دائماً: تأكيد العميل يبقي الطلب قيد الانتظار حتى موافقة
                    المالك
                  </p>
                </div>
                <span className="px-3 py-1 rounded-full bg-[#DCFCE7] text-[#15803D] text-xs font-bold shrink-0 whitespace-nowrap">
                  إلزامي
                </span>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
