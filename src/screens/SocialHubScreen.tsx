import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Menu,
  RefreshCw,
  MessageSquareMore,
  Megaphone,
  Facebook,
  Instagram,
  Users,
  Sparkles,
  Send,
  Copy,
  Check,
  Bookmark,
  Plus,
  Trash2,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  Image as ImageIcon,
  Link as LinkIcon,
} from 'lucide-react';
import { useLuster } from '../services/lusterStore';
import {
  MarketCode,
  SocialCommentItem,
  SocialPostDraftRecord,
} from '../types/luster';
import {
  MetaIntegrationsStatus,
  PublishTargetResult,
  fetchLiveMetaComments,
  fetchMetaIntegrationsStatus,
  publishMetaSocialPost,
  replyToMetaComment,
  requestAiSocialAssist,
} from '../services/metaIntegrationsService';
import {
  EmptyState,
  ErrorBanner,
  LoadingSkeleton,
} from '../components/ui/FeedbackStates';

interface SocialHubScreenProps {
  initialTab?: 'comments' | 'publish';
  prefillPostText?: string;
}

interface CustomFbGroup {
  id: string;
  name: string;
}

const PREVIEW_COMMENTS: SocialCommentItem[] = [
  {
    id: 'preview-c-1',
    platform: 'facebook',
    postId: 'preview-post-1',
    postTitle: 'مزيل الدهون LUSTER — قوة تنظيف فائقة للمطابخ والمنشآت',
    authorName: 'أحمد حسن',
    message: 'لو سمحت بكام عبوة الـ 4 لتر في مصر وهل متاح سعر جملة للمطاعم؟',
    createdAt: 'منذ 15 د',
    replied: false,
    replies: [],
    source: 'preview',
  },
  {
    id: 'preview-c-2',
    platform: 'instagram',
    postId: 'preview-post-2',
    postTitle: 'معطر الجو والمنسوجات LUSTER برائحة اللافندر والعود',
    authorName: '@noura.home',
    message: 'هل المعطر متوفر في السعودية والتوصيل للرياض خلال كام يوم؟',
    createdAt: 'منذ 38 د',
    replied: false,
    replies: [],
    source: 'preview',
  },
  {
    id: 'preview-c-3',
    platform: 'facebook',
    postId: 'preview-post-3',
    postTitle: 'ملمع الخشب LUSTER لحماية الأثاث ومنحه لمعاناً طبيعياً',
    authorName: 'ياسمين محمد',
    message: 'جربته ممتاز جداً، ممكن تفاصيل جملة الجملة للتوزيع؟',
    createdAt: 'منذ ساعة',
    replied: true,
    replies: [
      {
        id: 'preview-r-1',
        authorName: 'LUSTER',
        text: 'شكراً لرأيك الجميل أستاذة ياسمين! تواصلنا معك عبر الرسائل الخاصة لعرض أسعار الجملة.',
        createdAt: 'منذ 45 د',
      },
    ],
    source: 'preview',
  },
];

const POST_HISTORY_KEY = 'luster_social_posts_history_v1';
const CUSTOM_GROUPS_KEY = 'luster_custom_fb_groups_v1';

export function SocialHubScreen({
  initialTab = 'comments',
  prefillPostText = '',
}: SocialHubScreenProps) {
  const { products, priceMatrices, setDrawerOpen, navigate } = useLuster();

  const [activeTab, setActiveTab] = useState<'comments' | 'publish'>(
    initialTab
  );
  const [metaStatus, setMetaStatus] = useState<MetaIntegrationsStatus | null>(
    null
  );
  const [comments, setComments] = useState<SocialCommentItem[]>([]);
  const [liveConnected, setLiveConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Comments tab state
  const [commentFilter, setCommentFilter] = useState<
    'all' | 'unreplied' | 'replied' | 'facebook' | 'instagram'
  >('all');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [aiDraftingId, setAiDraftingId] = useState<string | null>(null);
  const [sendingReplyId, setSendingReplyId] = useState<string | null>(null);

  // Publish tab state
  const [postText, setPostText] = useState(prefillPostText);
  const [linkUrl, setLinkUrl] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [publishToPage, setPublishToPage] = useState(true);
  const [publishToInstagram, setPublishToInstagram] = useState(false);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [customGroups, setCustomGroups] = useState<CustomFbGroup[]>(() => {
    try {
      const raw = window.localStorage.getItem(CUSTOM_GROUPS_KEY);
      if (raw) return JSON.parse(raw) as CustomFbGroup[];
    } catch {
      // Ignore malformed localStorage
    }
    return [];
  });
  const [newGroupId, setNewGroupId] = useState('');
  const [newGroupName, setNewGroupName] = useState('');

  // AI post drafting state
  const [aiProductId, setAiProductId] = useState<string>('ALL');
  const [aiMarket, setAiMarket] = useState<MarketCode | 'ALL'>('ALL');
  const [aiTone, setAiTone] = useState<'page' | 'groups' | 'instagram'>(
    'page'
  );
  const [aiGoal, setAiGoal] = useState('');
  const [generatingPost, setGeneratingPost] = useState(false);

  // Publish submission + history
  const [publishing, setPublishing] = useState(false);
  const [publishResults, setPublishResults] = useState<PublishTargetResult[]>(
    []
  );
  const [copiedPost, setCopiedPost] = useState(false);
  const [postHistory, setPostHistory] = useState<SocialPostDraftRecord[]>(
    () => {
      try {
        const raw = window.localStorage.getItem(POST_HISTORY_KEY);
        if (raw) return JSON.parse(raw) as SocialPostDraftRecord[];
      } catch {
        // Ignore malformed localStorage
      }
      return [];
    }
  );

  useEffect(() => {
    if (initialTab) setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (prefillPostText) {
      setPostText(prefillPostText);
      setActiveTab('publish');
    }
  }, [prefillPostText]);

  const productsContext = useMemo(
    () =>
      products.map((p) => {
        const matrix = priceMatrices.find((m) => m.productId === p.id);
        return {
          name: p.name,
          category: p.category,
          sizes: p.sizes,
          availability: p.availability,
          prices: matrix?.bySize ?? {},
        };
      }),
    [products, priceMatrices]
  );

  const loadSocialData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [statusData, commentsData] = await Promise.all([
        fetchMetaIntegrationsStatus(),
        fetchLiveMetaComments(),
      ]);
      setMetaStatus(statusData);
      setLiveConnected(commentsData.connected);
      if (commentsData.connected) {
        setComments(commentsData.comments);
      } else {
        setComments(PREVIEW_COMMENTS);
      }
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'تعذر تحميل بيانات التعليقات والصفحات.'
      );
      setComments(PREVIEW_COMMENTS);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSocialData();
  }, [loadSocialData]);

  const persistPostHistory = (next: SocialPostDraftRecord[]) => {
    setPostHistory(next);
    try {
      window.localStorage.setItem(POST_HISTORY_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage error
    }
  };

  const persistCustomGroups = (next: CustomFbGroup[]) => {
    setCustomGroups(next);
    try {
      window.localStorage.setItem(CUSTOM_GROUPS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage error
    }
  };

  const selectedPage = metaStatus?.pages.find(
    (p) => p.id === metaStatus.selectedPageId
  );
  const linkedInstagram = selectedPage?.instagramAccount ?? null;

  const allAvailableGroups = useMemo(() => {
    const merged: Array<{
      id: string;
      name: string;
      badge: string;
      isCustom: boolean;
    }> = [];
    for (const g of metaStatus?.groups ?? []) {
      merged.push({
        id: g.id,
        name: g.name,
        badge: g.administrator ? 'مسؤول' : g.privacy || 'Meta',
        isCustom: false,
      });
    }
    for (const cg of customGroups) {
      if (!merged.some((m) => m.id === cg.id)) {
        merged.push({
          id: cg.id,
          name: cg.name,
          badge: 'يدوي',
          isCustom: true,
        });
      }
    }
    return merged;
  }, [metaStatus?.groups, customGroups]);

  const filteredComments = useMemo(() => {
    return comments.filter((c) => {
      if (commentFilter === 'unreplied') return !c.replied;
      if (commentFilter === 'replied') return c.replied;
      if (commentFilter === 'facebook') return c.platform === 'facebook';
      if (commentFilter === 'instagram') return c.platform === 'instagram';
      return true;
    });
  }, [comments, commentFilter]);

  const handleAiSuggestReply = async (comment: SocialCommentItem) => {
    setAiDraftingId(comment.id);
    setError(null);
    try {
      const suggestion = await requestAiSocialAssist({
        mode: 'draft_comment_reply',
        platform: comment.platform,
        commentText: comment.message,
        postTitle: comment.postTitle,
        productsContext,
      });
      setReplyDrafts((prev) => ({ ...prev, [comment.id]: suggestion }));
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'تعذر اقتراح رد بالذكاء الاصطناعي.'
      );
    } finally {
      setAiDraftingId(null);
    }
  };

  const handleSendCommentReply = async (comment: SocialCommentItem) => {
    const text = (replyDrafts[comment.id] ?? '').trim();
    if (!text) return;

    if (!metaStatus?.metaConnected || comment.source === 'preview') {
      setError(
        'هذا تعليق تجريبي للمعاينة فقط. للرد الفعلي على تعليقات العملاء عبر Meta، قم بربط حساب فيسبوك وإنستجرام من «الإعدادات والتكاملات».'
      );
      return;
    }

    setSendingReplyId(comment.id);
    setError(null);
    setNotice(null);
    try {
      const res = await replyToMetaComment({
        platform: comment.platform,
        commentId: comment.id,
        message: text,
      });

      setComments((prev) =>
        prev.map((c) =>
          c.id === comment.id
            ? {
                ...c,
                replied: true,
                replies: [
                  ...c.replies,
                  {
                    id: res.replyId || `reply-${Date.now()}`,
                    authorName: selectedPage?.name || 'LUSTER',
                    text,
                    createdAt: 'الآن',
                  },
                ],
              }
            : c
        )
      );
      setReplyDrafts((prev) => ({ ...prev, [comment.id]: '' }));
      setNotice('تم إرسال الرد على التعليق ونشره عبر Meta بنجاح.');
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'فشل إرسال الرد على التعليق.'
      );
    } finally {
      setSendingReplyId(null);
    }
  };

  const handleGenerateAiPost = async () => {
    setGeneratingPost(true);
    setError(null);
    try {
      const targetProd = products.find((p) => p.id === aiProductId);
      const generated = await requestAiSocialAssist({
        mode: 'draft_post',
        market: aiMarket,
        targetType: aiTone,
        productName: targetProd ? targetProd.name : 'جميع منتجات LUSTER',
        goal: aiGoal.trim() || undefined,
        productsContext,
      });
      setPostText(generated);
      setNotice('تم توليد نص المنشور بالذكاء الاصطناعي — يمكنك تعديله أو نشره الآن.');
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'تعذر توليد المنشور بالذكاء الاصطناعي.'
      );
    } finally {
      setGeneratingPost(false);
    }
  };

  const toggleGroupSelection = (groupId: string) => {
    setSelectedGroupIds((prev) =>
      prev.includes(groupId)
        ? prev.filter((id) => id !== groupId)
        : [...prev, groupId]
    );
  };

  const handleAddCustomGroup = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedId = newGroupId.trim();
    if (!trimmedId) return;
    const label = newGroupName.trim() || `جروب فيسبوك (${trimmedId})`;
    if (!customGroups.some((g) => g.id === trimmedId)) {
      persistCustomGroups([{ id: trimmedId, name: label }, ...customGroups]);
    }
    if (!selectedGroupIds.includes(trimmedId)) {
      setSelectedGroupIds((prev) => [...prev, trimmedId]);
    }
    setNewGroupId('');
    setNewGroupName('');
  };

  const handleRemoveCustomGroup = (groupId: string) => {
    persistCustomGroups(customGroups.filter((g) => g.id !== groupId));
    setSelectedGroupIds((prev) => prev.filter((id) => id !== groupId));
  };

  const handlePublishNow = async () => {
    const trimmed = postText.trim();
    if (!trimmed) {
      setError('يرجى كتابة نص المنشور أو توليده بالذكاء الاصطناعي أولاً.');
      return;
    }

    if (!publishToPage && !publishToInstagram && selectedGroupIds.length === 0) {
      setError('اختر وجهة واحدة على الأقل (الصفحة أو الجروبات أو إنستجرام).');
      return;
    }

    if (!metaStatus?.metaConnected) {
      setError(
        'حساب Meta غير متصل حالياً. اربط صفحة فيسبوك وحسابك من «الإعدادات والتكاملات» للنشر الفوري، أو احفظه كمسودة وانسخ النص.'
      );
      return;
    }

    setPublishing(true);
    setError(null);
    setNotice(null);
    setPublishResults([]);

    try {
      const response = await publishMetaSocialPost({
        message: trimmed,
        link: linkUrl.trim() || undefined,
        imageUrl: imageUrl.trim() || undefined,
        publishToPage,
        publishToInstagram,
        groupIds: selectedGroupIds,
      });

      setPublishResults(response.results);
      const anyOk = response.results.some((r) => r.ok);
      const allOk = response.results.every((r) => r.ok);

      const targetsList: string[] = [];
      if (publishToPage) targetsList.push(selectedPage?.name || 'صفحة فيسبوك');
      for (const gid of selectedGroupIds) {
        const g = allAvailableGroups.find((item) => item.id === gid);
        targetsList.push(g ? g.name : `جروب ${gid}`);
      }
      if (publishToInstagram) targetsList.push('إنستجرام');

      const newRecord: SocialPostDraftRecord = {
        id: `post-${Date.now()}`,
        text: trimmed,
        targets: targetsList,
        status: allOk ? 'published' : anyOk ? 'partial_error' : 'draft',
        createdAt: new Date().toLocaleTimeString('ar-EG', {
          hour: '2-digit',
          minute: '2-digit',
        }),
        externalIds: response.results
          .filter((r) => r.ok && r.postId)
          .map((r) => r.postId!),
        note: !allOk
          ? response.results
              .filter((r) => !r.ok)
              .map((r) => `${r.target}: ${r.error}`)
              .join(' | ')
          : undefined,
      };
      persistPostHistory([newRecord, ...postHistory.slice(0, 19)]);

      if (allOk) {
        setNotice('تم نشر المنشور بنجاح على جميع الوجهات المحددة.');
      } else if (anyOk) {
        setNotice('تم النشر على بعض الوجهات وتعذّر على أخرى. راجع التفاصيل أدناه.');
      } else {
        setError('تعذر النشر على الوجهات المحددة. راجع تفاصيل الرد من Meta أدناه.');
      }
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'حدث خطأ أثناء نشر المنشور.'
      );
    } finally {
      setPublishing(false);
    }
  };

  const handleSaveDraft = () => {
    const trimmed = postText.trim();
    if (!trimmed) return;
    const targetsList: string[] = [];
    if (publishToPage) targetsList.push(selectedPage?.name || 'صفحة فيسبوك');
    for (const gid of selectedGroupIds) {
      const g = allAvailableGroups.find((item) => item.id === gid);
      targetsList.push(g ? g.name : `جروب ${gid}`);
    }
    if (publishToInstagram) targetsList.push('إنستجرام');

    persistPostHistory([
      {
        id: `draft-${Date.now()}`,
        text: trimmed,
        targets: targetsList.length > 0 ? targetsList : ['مسودة عامة'],
        status: 'draft',
        createdAt: new Date().toLocaleTimeString('ar-EG', {
          hour: '2-digit',
          minute: '2-digit',
        }),
      },
      ...postHistory.slice(0, 19),
    ]);
    setNotice('تم حفظ المنشور في قائمة المسودات المحلية.');
  };

  const handleCopyPostText = async () => {
    if (!postText.trim()) return;
    try {
      await navigator.clipboard.writeText(postText);
      setCopiedPost(true);
      window.setTimeout(() => setCopiedPost(false), 2000);
    } catch {
      setCopiedPost(false);
    }
  };

  return (
    <div className="pb-32 min-h-dvh bg-[#F7F6FC]">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-20 bg-[#F7F6FC]/95 backdrop-blur-md px-4 pt-3 pb-3 border-b border-[var(--luster-border)]/80 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="القائمة"
            className="w-11 h-11 rounded-2xl bg-white border border-[var(--luster-border)] flex items-center justify-center text-[#1A1625]"
          >
            <Menu className="w-5 h-5" />
          </button>

          <h1 className="text-lg font-extrabold text-[#1A1625]">
            التعليقات والنشر
          </h1>

          <button
            type="button"
            onClick={loadSocialData}
            aria-label="تحديث البيانات"
            className="w-11 h-11 rounded-2xl bg-white border border-[var(--luster-border)] flex items-center justify-center text-[#5B556B]"
          >
            <RefreshCw
              className={`w-5 h-5 ${loading ? 'animate-spin' : ''}`}
            />
          </button>
        </div>

        {/* Meta Connection Indicator Bar */}
        <div className="flex items-center justify-between gap-2 bg-white rounded-2xl px-3.5 py-2.5 border border-[var(--luster-border)]">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                metaStatus?.metaConnected ? 'bg-[#16A34A]' : 'bg-[#F59E0B]'
              }`}
            />
            <span className="text-sm font-bold text-[#1A1625] truncate">
              {metaStatus?.metaConnected
                ? `متصل: ${selectedPage?.name || 'حساب Meta'}`
                : 'Meta غير مربوط حالياً (وضع المعاينة)'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => navigate({ screen: 'settings' })}
            className="text-xs font-extrabold text-[#6D28D9] inline-flex items-center gap-1 shrink-0 whitespace-nowrap"
          >
            <span>{metaStatus?.metaConnected ? 'الإعدادات' : 'ربط الآن'}</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Main Screen Tabs */}
        <div className="grid grid-cols-2 gap-1.5 bg-[#EFEBF9] p-1 rounded-2xl">
          <button
            type="button"
            onClick={() => setActiveTab('comments')}
            className={`min-h-[44px] rounded-xl text-sm font-extrabold inline-flex items-center justify-center gap-1.5 transition-all ${
              activeTab === 'comments'
                ? 'bg-white text-[#6D28D9] shadow-xs'
                : 'text-[#524C63]'
            }`}
          >
            <MessageSquareMore className="w-4 h-4" />
            <span>الرد على التعليقات</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('publish')}
            className={`min-h-[44px] rounded-xl text-sm font-extrabold inline-flex items-center justify-center gap-1.5 transition-all ${
              activeTab === 'publish'
                ? 'bg-white text-[#6D28D9] shadow-xs'
                : 'text-[#524C63]'
            }`}
          >
            <Megaphone className="w-4 h-4" />
            <span>نشر البوستات</span>
          </button>
        </div>
      </header>

      <main className="px-4 pt-3 space-y-4">
        {error && (
          <ErrorBanner
            message={error}
            onDismiss={() => setError(null)}
            onRetry={loadSocialData}
          />
        )}

        {notice && (
          <div className="rounded-[16px] bg-[#DCFCE7] border border-[#BBF7D0] px-4 py-3 text-sm font-bold text-[#15803D]">
            {notice}
          </div>
        )}

        {loading && comments.length === 0 ? (
          <LoadingSkeleton rows={4} />
        ) : activeTab === 'comments' ? (
          <>
            {!liveConnected && (
              <div className="rounded-[18px] bg-[#FFFBEB] border border-[#FDE68A] p-4 space-y-2.5">
                <p className="text-sm font-extrabold text-[#92400E]">
                  عرض تجريبي لتعليقات فيسبوك وإنستجرام
                </p>
                <p className="text-sm text-[#78350F] leading-relaxed">
                  يمكنك تجربة اقتراح الردود بالذكاء الاصطناعي الآن. لجلب
                  التعليقات الفعلية وإرسال الردود مباشرة لصفحتك، اربط حساب Meta.
                </p>
                <button
                  type="button"
                  onClick={() => navigate({ screen: 'settings' })}
                  className="min-h-[42px] px-4 rounded-xl bg-[#D97706] text-white text-sm font-extrabold inline-flex items-center gap-1.5"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>ربط Meta من الإعدادات والتكاملات</span>
                </button>
              </div>
            )}

            {/* Comment Filter Chips */}
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              {(
                [
                  { id: 'all', label: `الكل (${comments.length})` },
                  {
                    id: 'unreplied',
                    label: `بانتظار الرد (${
                      comments.filter((c) => !c.replied).length
                    })`,
                  },
                  { id: 'replied', label: 'تم الرد' },
                  { id: 'facebook', label: 'فيسبوك' },
                  { id: 'instagram', label: 'إنستجرام' },
                ] as const
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setCommentFilter(chip.id)}
                  className={`min-h-[40px] px-3.5 rounded-full text-sm font-bold whitespace-nowrap border transition-colors ${
                    commentFilter === chip.id
                      ? 'bg-[#6D28D9] text-white border-[#6D28D9]'
                      : 'bg-white text-[#524C63] border-[var(--luster-border)]'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            {filteredComments.length === 0 ? (
              <EmptyState
                title="لا توجد تعليقات مطابقة"
                description="جرّب تغيير الفلتر أو اضغط تحديث لجلب أحدث تعليقات صفحة فيسبوك وإنستجرام."
                actionLabel="عرض كل التعليقات"
                onAction={() => setCommentFilter('all')}
              />
            ) : (
              <section className="space-y-3.5">
                {filteredComments.map((comment) => {
                  const draftValue = replyDrafts[comment.id] ?? '';
                  const isAiLoading = aiDraftingId === comment.id;
                  const isSending = sendingReplyId === comment.id;

                  return (
                    <article
                      key={comment.id}
                      className="bg-white rounded-[20px] p-4 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] space-y-3"
                    >
                      {/* Comment Author & Platform Row */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                              comment.platform === 'instagram'
                                ? 'bg-[#FDF2F8] text-[#E1306C]'
                                : 'bg-[#EFF6FF] text-[#1877F2]'
                            }`}
                          >
                            {comment.platform === 'instagram' ? (
                              <Instagram className="w-5 h-5" />
                            ) : (
                              <Facebook className="w-5 h-5" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-base font-extrabold text-[#1A1625] truncate">
                              {comment.authorName}
                            </p>
                            <p className="text-xs text-[#7C7591]">
                              {comment.platform === 'instagram'
                                ? 'إنستجرام'
                                : 'فيسبوك'}{' '}
                              · {comment.createdAt}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <span
                            className={`px-2.5 py-1 rounded-full text-xs font-bold whitespace-nowrap ${
                              comment.replied
                                ? 'bg-[#DCFCE7] text-[#15803D]'
                                : 'bg-[#FEF3C7] text-[#B45309]'
                            }`}
                          >
                            {comment.replied ? 'تم الرد' : 'بانتظار الرد'}
                          </span>
                          {comment.source === 'preview' && (
                            <span className="px-2 py-0.5 rounded-md bg-[#F3F4F6] text-[#6B7280] text-[11px] font-bold">
                              عرض تجريبي
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Referenced Post */}
                      <div className="px-3 py-2 rounded-xl bg-[#FAF9FE] border border-[var(--luster-border)] text-xs font-bold text-[#5B556B] line-clamp-1">
                        على منشور: {comment.postTitle}
                      </div>

                      {/* Comment Message */}
                      <p className="text-base font-medium text-[#1A1625] leading-relaxed">
                        {comment.message}
                      </p>

                      {/* Existing Replies */}
                      {comment.replies.length > 0 && (
                        <div className="space-y-2 ps-3 border-s-2 border-[#DDD6FE]">
                          {comment.replies.map((rep) => (
                            <div
                              key={rep.id}
                              className="p-3 rounded-xl bg-[#F5F3FF] space-y-1"
                            >
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-extrabold text-[#5B21B6]">
                                  {rep.authorName}
                                </span>
                                <span className="text-[#7C7591]">
                                  {rep.createdAt}
                                </span>
                              </div>
                              <p className="text-sm text-[#1A1625] leading-relaxed">
                                {rep.text}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Reply Composer + AI Assist */}
                      <div className="pt-2 border-t border-[var(--luster-border)] space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#5B556B]">
                            الرد العام على التعليق:
                          </span>
                          <button
                            type="button"
                            disabled={isAiLoading}
                            onClick={() => handleAiSuggestReply(comment)}
                            className="min-h-[36px] px-3 rounded-xl bg-[#F5F3FF] border border-[#DDD6FE] text-[#6D28D9] text-xs font-extrabold inline-flex items-center gap-1.5 hover:bg-[#EDE9FE]"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>
                              {isAiLoading
                                ? 'جاري الصياغة...'
                                : 'اقتراح رد بالذكاء'}
                            </span>
                          </button>
                        </div>

                        <textarea
                          rows={2}
                          value={draftValue}
                          onChange={(e) =>
                            setReplyDrafts((prev) => ({
                              ...prev,
                              [comment.id]: e.target.value,
                            }))
                          }
                          placeholder="اكتب ردك على تعليق العميل هنا..."
                          className="w-full rounded-xl bg-[#FAF9FE] border border-[var(--luster-border-strong)] p-3 text-sm text-[#1A1625] placeholder:text-[#7C7591] focus:outline-none focus:border-[#6D28D9]"
                        />

                        <button
                          type="button"
                          disabled={isSending || !draftValue.trim()}
                          onClick={() => handleSendCommentReply(comment)}
                          className="w-full min-h-[44px] rounded-xl bg-[#6D28D9] disabled:bg-[#DDD6FE] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 hover:bg-[#5B21B6]"
                        >
                          <Send className="w-4 h-4 -scale-x-100" />
                          <span>
                            {isSending
                              ? 'جاري إرسال الرد...'
                              : 'إرسال الرد عبر Meta'}
                          </span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </section>
            )}
          </>
        ) : (
          /* TAB 2: PUBLISH POSTS TO PAGE, GROUPS & INSTAGRAM */
          <>
            {/* AI Post Generator Box */}
            <section className="bg-white rounded-[20px] p-4 border border-[#DDD6FE] shadow-[var(--luster-shadow-card)] space-y-3">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-[#EDE9FE] text-[#6D28D9] flex items-center justify-center shrink-0">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-extrabold text-[#1A1625]">
                    صياغة المنشور بالذكاء الاصطناعي
                  </h2>
                  <p className="text-xs text-[#6B6580]">
                    توليد محتوى تسويقي مبني على منتجات وأسعار LUSTER
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <select
                  value={aiProductId}
                  onChange={(e) => setAiProductId(e.target.value)}
                  className="h-11 rounded-xl border border-[var(--luster-border-strong)] px-3 text-sm font-bold bg-[#FAF9FE]"
                >
                  <option value="ALL">جميع منتجات LUSTER</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>

                <select
                  value={aiMarket}
                  onChange={(e) =>
                    setAiMarket(e.target.value as MarketCode | 'ALL')
                  }
                  className="h-11 rounded-xl border border-[var(--luster-border-strong)] px-3 text-sm font-bold bg-[#FAF9FE]"
                >
                  <option value="ALL">مصر والسعودية</option>
                  <option value="EG">🇪🇬 مصر (ج.م)</option>
                  <option value="SA">🇸🇦 السعودية (ر.س)</option>
                </select>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'page', label: 'منشور صفحة' },
                    { id: 'groups', label: 'بوست جروبات' },
                    { id: 'instagram', label: 'إنستجرام' },
                  ] as const
                ).map((tone) => (
                  <button
                    key={tone.id}
                    type="button"
                    onClick={() => setAiTone(tone.id)}
                    className={`min-h-[40px] rounded-xl text-xs font-bold border transition-colors ${
                      aiTone === tone.id
                        ? 'bg-[#EDE9FE] text-[#5B21B6] border-[#C4B5FD]'
                        : 'bg-[#FAF9FE] text-[#524C63] border-[var(--luster-border)]'
                    }`}
                  >
                    {tone.label}
                  </button>
                ))}
              </div>

              <input
                type="text"
                value={aiGoal}
                onChange={(e) => setAiGoal(e.target.value)}
                placeholder="زاوية أو عرض محدد (مثال: خصم لطلبات الجملة والمطاعم)"
                className="w-full h-11 rounded-xl border border-[var(--luster-border-strong)] px-3 text-sm bg-[#FAF9FE]"
              />

              <button
                type="button"
                disabled={generatingPost}
                onClick={handleGenerateAiPost}
                className="w-full min-h-[46px] rounded-xl bg-gradient-to-l from-[#5B21B6] to-[#7C3AED] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 hover:brightness-105"
              >
                <Sparkles className="w-4 h-4 text-[#FDE68A]" />
                <span>
                  {generatingPost
                    ? 'جاري كتابة المنشور...'
                    : 'توليد نص المنشور بالذكاء الاصطناعي'}
                </span>
              </button>
            </section>

            {/* Post Composer Card */}
            <section className="bg-white rounded-[20px] p-4 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-extrabold text-[#1A1625]">
                  محتوى البوست
                </h2>
                <button
                  type="button"
                  onClick={handleCopyPostText}
                  disabled={!postText.trim()}
                  className="text-xs font-extrabold text-[#6D28D9] inline-flex items-center gap-1 disabled:opacity-40"
                >
                  {copiedPost ? (
                    <>
                      <Check className="w-4 h-4" />
                      <span>تم النسخ</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      <span>نسخ للنشر اليدوي</span>
                    </>
                  )}
                </button>
              </div>

              <textarea
                rows={5}
                value={postText}
                onChange={(e) => setPostText(e.target.value)}
                placeholder="اكتب نص المنشور التسويقي الذي تريد نشره على الصفحة والجروبات..."
                className="w-full rounded-2xl bg-[#FAF9FE] border border-[var(--luster-border-strong)] p-3.5 text-base text-[#1A1625] leading-relaxed placeholder:text-[#7C7591] focus:outline-none focus:border-[#6D28D9]"
              />

              <div className="space-y-2.5">
                <div className="relative">
                  <LinkIcon className="w-4 h-4 text-[#7C7591] absolute top-3.5 start-3" />
                  <input
                    type="url"
                    dir="ltr"
                    value={linkUrl}
                    onChange={(e) => setLinkUrl(e.target.value)}
                    placeholder="رابط مرفق اختياري (https://...)"
                    className="w-full h-11 rounded-xl border border-[var(--luster-border-strong)] ps-9 pe-3 text-sm bg-[#FAF9FE]"
                  />
                </div>

                <div className="relative">
                  <ImageIcon className="w-4 h-4 text-[#7C7591] absolute top-3.5 start-3" />
                  <input
                    type="url"
                    dir="ltr"
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    placeholder="رابط صورة عام (مطلوب للنشر على إنستجرام)"
                    className="w-full h-11 rounded-xl border border-[var(--luster-border-strong)] ps-9 pe-3 text-sm bg-[#FAF9FE]"
                  />
                </div>
              </div>
            </section>

            {/* Destinations Selection: Page, Groups, Instagram */}
            <section className="bg-white rounded-[20px] p-4 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] space-y-3.5">
              <h2 className="text-base font-extrabold text-[#1A1625]">
                اختر وجهات النشر
              </h2>

              {/* Facebook Page Toggle */}
              <label className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-[#FAF9FE] border border-[var(--luster-border)] cursor-pointer">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] text-[#1877F2] flex items-center justify-center shrink-0">
                    <Facebook className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold text-[#1A1625]">
                      صفحة فيسبوك الرئيسية
                    </p>
                    <p className="text-xs text-[#6B6580] truncate">
                      {selectedPage?.name || 'اربط الصفحة من الإعدادات'}
                    </p>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={publishToPage}
                  onChange={(e) => setPublishToPage(e.target.checked)}
                  className="w-5 h-5 accent-[#6D28D9] shrink-0"
                />
              </label>

              {/* Facebook Groups Selection + Manual Group ID Adder */}
              <div className="p-3.5 rounded-2xl bg-[#FAF9FE] border border-[var(--luster-border)] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-10 h-10 rounded-xl bg-[#EEF2FF] text-[#4F46E5] flex items-center justify-center shrink-0">
                      <Users className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="text-sm font-extrabold text-[#1A1625]">
                        جروبات فيسبوك ({selectedGroupIds.length} محدد)
                      </p>
                      <p className="text-xs text-[#6B6580]">
                        انشر في جروباتك المربوطة أو أضف معرّف جروب
                      </p>
                    </div>
                  </div>
                </div>

                {allAvailableGroups.length > 0 ? (
                  <div className="space-y-2">
                    {allAvailableGroups.map((grp) => {
                      const checked = selectedGroupIds.includes(grp.id);
                      return (
                        <div
                          key={grp.id}
                          className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white border border-[var(--luster-border)]"
                        >
                          <label className="flex items-center gap-2.5 flex-1 min-w-0 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleGroupSelection(grp.id)}
                              className="w-5 h-5 accent-[#6D28D9] shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-[#1A1625] truncate">
                                {grp.name}
                              </p>
                              <p dir="ltr" className="text-xs text-[#7C7591]">
                                {grp.id} · {grp.badge}
                              </p>
                            </div>
                          </label>
                          {grp.isCustom && (
                            <button
                              type="button"
                              onClick={() => handleRemoveCustomGroup(grp.id)}
                              aria-label="حذف الجروب"
                              className="w-8 h-8 rounded-lg bg-[#FEF2F2] text-[#DC2626] flex items-center justify-center shrink-0"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-[#6B6580] leading-relaxed">
                    لم يتم استيراد جروبات من Meta بعد. يمكنك إضافة معرّف الجروب
                    (Group ID) أدناه لتحديده للنشر:
                  </p>
                )}

                <form
                  onSubmit={handleAddCustomGroup}
                  className="grid grid-cols-1 gap-2 pt-1"
                >
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      dir="ltr"
                      value={newGroupId}
                      onChange={(e) => setNewGroupId(e.target.value)}
                      placeholder="Group ID (مثال: 123456789)"
                      className="h-10 rounded-xl bg-white border border-[var(--luster-border-strong)] px-3 text-xs"
                    />
                    <input
                      type="text"
                      value={newGroupName}
                      onChange={(e) => setNewGroupName(e.target.value)}
                      placeholder="اسم الجروب (اختياري)"
                      className="h-10 rounded-xl bg-white border border-[var(--luster-border-strong)] px-3 text-xs"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={!newGroupId.trim()}
                    className="min-h-[38px] rounded-xl bg-[#EDE9FE] disabled:opacity-50 text-[#5B21B6] text-xs font-extrabold inline-flex items-center justify-center gap-1"
                  >
                    <Plus className="w-4 h-4" />
                    <span>إضافة جروب للقائمة</span>
                  </button>
                </form>
              </div>

              {/* Instagram Toggle */}
              <label className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-[#FAF9FE] border border-[var(--luster-border)] cursor-pointer">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#FDF2F8] text-[#E1306C] flex items-center justify-center shrink-0">
                    <Instagram className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold text-[#1A1625]">
                      حساب إنستجرام للأعمال
                    </p>
                    <p className="text-xs text-[#6B6580] truncate">
                      {linkedInstagram
                        ? `@${linkedInstagram.username || linkedInstagram.id}`
                        : 'يتطلب صورة عامة + حساب مرتبط بالصفحة'}
                    </p>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={publishToInstagram}
                  onChange={(e) => setPublishToInstagram(e.target.checked)}
                  className="w-5 h-5 accent-[#6D28D9] shrink-0"
                />
              </label>

              {/* Primary Publish & Save Draft Actions */}
              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  disabled={publishing || !postText.trim()}
                  onClick={handlePublishNow}
                  className="w-full min-h-[50px] rounded-2xl bg-[#6D28D9] disabled:bg-[#DDD6FE] text-white text-base font-extrabold inline-flex items-center justify-center gap-2 hover:bg-[#5B21B6]"
                >
                  <Send className="w-5 h-5 -scale-x-100" />
                  <span>
                    {publishing
                      ? 'جاري النشر عبر Meta...'
                      : 'نشر البوست الآن على المحدد'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={!postText.trim()}
                  onClick={handleSaveDraft}
                  className="w-full min-h-[44px] rounded-xl bg-[#F5F3FF] border border-[#DDD6FE] disabled:opacity-50 text-[#5B21B6] text-sm font-extrabold inline-flex items-center justify-center gap-1.5"
                >
                  <Bookmark className="w-4 h-4" />
                  <span>حفظ كمسودة محلية</span>
                </button>
              </div>

              {/* Per-target Live Publish Results */}
              {publishResults.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-[var(--luster-border)]">
                  <p className="text-xs font-extrabold text-[#5B556B]">
                    نتيجة النشر لكل وجهة:
                  </p>
                  {publishResults.map((res, idx) => (
                    <div
                      key={`${res.target}-${idx}`}
                      className={`p-3 rounded-xl border text-sm flex items-start gap-2 ${
                        res.ok
                          ? 'bg-[#DCFCE7] border-[#BBF7D0] text-[#15803D]'
                          : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
                      }`}
                    >
                      {res.ok ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      ) : (
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <p className="font-extrabold">{res.target}</p>
                        {res.ok && res.postId ? (
                          <p dir="ltr" className="text-xs truncate">
                            Post ID: {res.postId}
                          </p>
                        ) : (
                          <p className="text-xs leading-relaxed">{res.error}</p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Saved Drafts & Recent Publishing Log */}
            {postHistory.length > 0 && (
              <section className="space-y-2.5">
                <h2 className="text-base font-extrabold text-[#1A1625]">
                  سجل المنشورات والمسودات ({postHistory.length})
                </h2>
                <div className="space-y-2.5">
                  {postHistory.map((item) => (
                    <div
                      key={item.id}
                      className="bg-white rounded-[18px] p-4 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                            item.status === 'published'
                              ? 'bg-[#DCFCE7] text-[#15803D]'
                              : item.status === 'partial_error'
                              ? 'bg-[#FEF3C7] text-[#B45309]'
                              : 'bg-[#EDE9FE] text-[#5B21B6]'
                          }`}
                        >
                          {item.status === 'published'
                            ? 'تم النشر'
                            : item.status === 'partial_error'
                            ? 'نشر جزئي'
                            : 'مسودة'}
                        </span>
                        <span className="text-xs text-[#7C7591]">
                          {item.createdAt}
                        </span>
                      </div>

                      <p className="text-sm text-[#1A1625] line-clamp-3 whitespace-pre-line leading-relaxed">
                        {item.text}
                      </p>

                      <p className="text-xs font-bold text-[#6B6580]">
                        الوجهات: {item.targets.join(' · ')}
                      </p>

                      {item.note && (
                        <p className="text-xs text-[#DC2626]">{item.note}</p>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setPostText(item.text)}
                          className="text-xs font-extrabold text-[#6D28D9] hover:underline"
                        >
                          تحميل في المحرر
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            persistPostHistory(
                              postHistory.filter((p) => p.id !== item.id)
                            )
                          }
                          className="text-xs font-bold text-[#DC2626]"
                        >
                          حذف
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
