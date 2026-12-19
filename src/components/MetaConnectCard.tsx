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
  tone: 'idle' | 'busy' | 'ok' | 'warn';
}

const COPY: Record<MetaConnectState, Copy> = {
  not_configured: {
    title: 'الربط مش متاح دلوقتي',
    body: 'مش محتاج تعمل حاجة.',
    tone: 'warn',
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
  onConnect: () => void;
  onDisconnect: () => void;
}

export function MetaConnectCard({ status, connecting, failed, onConnect, onDisconnect }: Props) {
  const state = metaConnectState(status, connecting, Boolean(failed));
  const copy = COPY[state];
  const connected = state === 'connected';

  const shell =
    copy.tone === 'ok'
      ? 'from-[#065F46] via-[#047857] to-[#10B981]'
      : copy.tone === 'warn'
        ? 'from-[#7C2D12] via-[#B45309] to-[#F59E0B]'
        : 'from-[#5B21B6] via-[#6D28D9] to-[#8B5CF6]';

  const primary = () => {
    if (copy.action === 'connect' || copy.action === 'reconnect') onConnect();
    if (copy.action === 'disconnect') onDisconnect();
  };

  return (
    <section
      className={`rounded-[22px] bg-gradient-to-l ${shell} p-5 text-white shadow-[var(--luster-shadow-hero)] space-y-3`}
    >
      <div className="flex items-center gap-2.5">
        <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
          {connected ? <CheckCircle2 className="w-5 h-5" /> : <Facebook className="w-5 h-5" />}
        </div>
        <h2 className="text-lg font-extrabold">{copy.title}</h2>
      </div>

      <p className="text-sm text-white/95 leading-relaxed">{copy.body}</p>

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
