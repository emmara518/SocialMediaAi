import React from 'react';
import { CheckCircle2, ExternalLink, LogOut, RefreshCw, Facebook } from 'lucide-react';
import type { MetaIntegrationsStatus } from '../services/metaIntegrationsService';

/**
 * The whole account-connection story in one card: one state, one sentence, one
 * button. The five states a person can actually be in are derived here so the
 * screen never shows a dead end or an API name.
 *
 * not_configured  the panel has no Meta app yet — nothing the operator can do
 * disconnected    nothing connected, connect is the only sensible action
 * connecting      the Meta window is open
 * expired         a connection existed and its token window passed
 * no_pages        connected, but the account administers no page
 * connected       connected with at least one page
 */
export type MetaConnectState =
  | 'not_configured'
  | 'disconnected'
  | 'connecting'
  | 'expired'
  | 'no_pages'
  | 'connected'
  | 'failed';

export function metaConnectState(
  status: MetaIntegrationsStatus | null,
  connecting: boolean,
  failed = false
): MetaConnectState {
  if (connecting) return 'connecting';
  if (failed) return 'failed';
  if (!status) return 'disconnected';
  if (!status.oauthConfigured) return 'not_configured';
  if (status.metaConnected) return status.pages.length > 0 ? 'connected' : 'no_pages';
  if (status.sessionExpired) return 'expired';
  return 'disconnected';
}

interface Copy {
  title: string;
  body: string;
  action?: 'connect' | 'reconnect' | 'disconnect' | 'wait' | 'none';
  actionLabel?: string;
  tone: 'idle' | 'busy' | 'ok' | 'warn' | 'quiet';
}

const COPY: Record<MetaConnectState, Copy> = {
  not_configured: {
    title: 'الربط مش متاح دلوقتي',
    body: 'مش محتاج تعمل حاجة.',
    tone: 'quiet',
  },
  failed: {
    title: 'الربط مكتملش',
    body: 'النافذة اتقفلت قبل ما نخلص. جرّب تاني — دقيقة واحدة.',
    action: 'reconnect',
    actionLabel: 'جرّب تاني',
    tone: 'warn',
  },
  disconnected: {
    title: 'اربط صفحتك على فيسبوك',
    body: 'دخول واحد يربط صفحتك وإنستجرام، وبعدها الرسائل والتعليقات توصل هنا.',
    action: 'connect',
    actionLabel: 'اربط صفحتك',
    tone: 'idle',
  },
  connecting: {
    title: 'كمّل من النافذة اللي فتحت',
    body: 'اختار صفحتك ووافق، والنافذة هتقفل لوحدها وترجع هنا.',
    action: 'wait',
    actionLabel: 'مستنيينك...',
    tone: 'busy',
  },
  expired: {
    title: 'محتاج تدخل تاني',
    body: 'الربط القديم انتهت صلاحيته. دوس واربط من جديد — دقيقة واحدة.',
    action: 'reconnect',
    actionLabel: 'اربط من تاني',
    tone: 'warn',
  },
  no_pages: {
    title: 'الحساب ده مش عليه صفحة',
    body: 'الحساب اللي دخلت بيه مش مدير على أي صفحة. سجّل دخول بحساب مدير الصفحة، أو اعمل صفحة الأول.',
    action: 'reconnect',
    actionLabel: 'دخول بحساب تاني',
    tone: 'warn',
  },
  connected: {
    title: 'تم الربط',
    body: 'صفحتك مربوطة والرسائل والتعليقات بتوصل هنا.',
    action: 'disconnect',
    actionLabel: 'افصل الحساب',
    tone: 'ok',
  },
};

interface Props {
  status: MetaIntegrationsStatus | null;
  connecting: boolean;
  failed?: boolean;
  channels?: { facebook: boolean; instagram: boolean; whatsapp: boolean };
  /** Live state from Meta: is the page actually sending us events? */
  webhookSubscribed?: boolean | null;
  resubscribing?: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
  onResubscribe?: () => void;
}

export function MetaConnectCard({
  status,
  connecting,
  failed,
  channels,
  webhookSubscribed,
  resubscribing,
  onConnect,
  onDisconnect,
  onResubscribe,
}: Props) {
  const state = metaConnectState(status, connecting, Boolean(failed));
  const copy = COPY[state];
  const connected = state === 'connected';
  // A connected page that Meta does not list as subscribed receives nothing.
  // Saying "messages arrive here" in that state would be a lie, so the card
  // says what is true and offers the one action that fixes it.
  const subscriptionBroken = connected && webhookSubscribed === false;
  const body = subscriptionBroken
    ? 'الصفحة مربوطة، بس ميتا لسه مش بتبعت لنا الرسائل والتعليقات.'
    : copy.body;

  // Orange and purple both mean "there is something for you to do". When there
  // is nothing to do, the card is quiet: no colour shouting at the operator.
  const shell =
    copy.tone === 'ok'
      ? 'from-[#065F46] via-[#047857] to-[#10B981]'
      : copy.tone === 'quiet'
        ? 'from-[#F3F4F6] via-[#EDEBF3] to-[#E7E4F0]'
        : copy.tone === 'warn'
          ? 'from-[#7C2D12] via-[#B45309] to-[#F59E0B]'
          : 'from-[#5B21B6] via-[#6D28D9] to-[#8B5CF6]';

  const quiet = copy.tone === 'quiet';
  const textMain = quiet ? 'text-[#1A1625]' : 'text-white';
  const textSub = quiet ? 'text-[#5B556B]' : 'text-white/95';

  const primary = () => {
    if (copy.action === 'connect' || copy.action === 'reconnect') onConnect();
    if (copy.action === 'disconnect') onDisconnect();
  };

  return (
    <section
      className={`rounded-[22px] bg-gradient-to-l ${shell} p-5 ${textMain} shadow-[var(--luster-shadow-hero)] space-y-3`}
    >
      <div className="flex items-center gap-2.5">
        <div
          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
            quiet ? 'bg-white text-[#6D28D9]' : 'bg-white/15'
          }`}
        >
          {connected ? <CheckCircle2 className="w-5 h-5" /> : <Facebook className="w-5 h-5" />}
        </div>
        <h2 className="text-lg font-extrabold">{copy.title}</h2>
      </div>

      <p className={`text-sm leading-relaxed ${textSub}`}>{body}</p>

      {subscriptionBroken && onResubscribe && (
        <button
          type="button"
          onClick={onResubscribe}
          disabled={Boolean(resubscribing)}
          className="w-full min-h-[48px] rounded-[14px] bg-white text-[#5B21B6] text-base font-extrabold flex items-center justify-center gap-2 hover:bg-[#FAF8FF] active:scale-[0.98] disabled:opacity-70"
        >
          <RefreshCw className={`w-4 h-4 ${resubscribing ? 'animate-spin' : ''}`} />
          <span>إعادة محاولة توصيل الأحداث</span>
        </button>
      )}

      {channels && (
        <div className="flex flex-wrap gap-2">
          {[
            { key: 'facebook', label: 'فيسبوك', on: channels.facebook },
            { key: 'instagram', label: 'إنستجرام', on: channels.instagram },
            { key: 'whatsapp', label: 'واتساب', on: channels.whatsapp },
          ].map((channel) => (
            <span
              key={channel.key}
              className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                channel.on
                  ? 'bg-[#DCFCE7] text-[#15803D]'
                  : quiet
                    ? 'bg-white/70 text-[#6B6580]'
                    : 'bg-white/15 text-white/90'
              }`}
            >
              {channel.on ? `${channel.label} ✓` : `${channel.label}: مش مربوط`}
            </span>
          ))}
        </div>
      )}

      {copy.action && copy.action !== 'none' && (
        <button
          type="button"
          onClick={primary}
          disabled={copy.action === 'wait'}
          className={`w-full min-h-[48px] rounded-[14px] text-base font-extrabold flex items-center justify-center gap-2 transition-all ${
            connected
              ? 'bg-white/15 border border-white/30 text-white hover:bg-white/25'
              : 'bg-white text-[#5B21B6] hover:bg-[#FAF8FF] active:scale-[0.98]'
          } ${copy.action === 'wait' ? 'opacity-70' : ''}`}
        >
          {copy.action === 'wait' ? (
            <RefreshCw className="w-4 h-4 animate-spin" />
          ) : copy.action === 'disconnect' ? (
            <LogOut className="w-4 h-4" />
          ) : (
            <ExternalLink className="w-4 h-4" />
          )}
          <span>{copy.actionLabel}</span>
        </button>
      )}
    </section>
  );
}
