import { generateJson } from './provider.ts';
import type { CatalogProduct } from './catalog.ts';

/**
 * The sales assistant's answer engine.
 *
 * One function, used by two callers: the HTTP route the panel calls while a
 * human is watching, and the webhook loop that answers a customer when nobody
 * is. The generator is injectable so the inbox loop can be tested without a
 * Gemini key.
 */

export interface SalesReplyMessage {
  sender: 'customer' | 'ai' | 'human';
  text: string;
}

export interface SalesReplyInput {
  customerName: string;
  market: 'EG' | 'SA';
  channel: 'whatsapp' | 'facebook' | 'instagram';
  controlMode?: 'ai' | 'needs_human' | 'human_active';
  messages: SalesReplyMessage[];
  products: CatalogProduct[];
  knowledgeBase: Array<{ title: string; summary: string }>;
  draftOnly?: boolean;
}

export interface SalesReplyOutput {
  skipped?: boolean;
  reason?: string;
  reply?: string;
  shouldEscalateToHuman?: boolean;
  escalationReason?: string;
}

export type SalesReplyGenerator = (input: SalesReplyInput) => Promise<SalesReplyOutput>;

const REPLY_SCHEMA = {
  type: 'object' as const,
  properties: {
    reply: { type: 'string' as const, description: 'الرد المقترح باللغة العربية لإرساله للعميل' },
    shouldEscalateToHuman: {
      type: 'boolean' as const,
      description: 'هل تتطلب الرسالة تدخل موظف بشري (خصومات خاصة أو تعديل طلب أو استفسار فني حساس)؟',
    },
    escalationReason: { type: 'string' as const, description: 'سبب مختصر للتصعيد إن وجد' },
  },
  required: ['reply', 'shouldEscalateToHuman'],
};

async function realGenerate(input: SalesReplyInput): Promise<SalesReplyOutput> {
  const marketLabel = input.market === 'SA' ? 'السعودية (العملة: ر.س)' : 'مصر (العملة: ج.م)';
  const historyText = input.messages
    .slice(-10)
    .map((message) => {
      const who =
        message.sender === 'customer'
          ? `العميل (${input.customerName || 'عميل'})`
          : message.sender === 'human'
          ? 'الموظف البشري'
          : 'مساعد LUSTER';
      return `${who}: ${message.text}`;
    })
    .join('\n');

  const prompt = `أنت مساعد المبيعات الذكي الرسمي لعلامة LUSTER عبر ${
    input.channel === 'instagram'
      ? 'إنستجرام'
      : input.channel === 'facebook'
      ? 'ماسنجر فيسبوك'
      : 'واتساب'
  }.
سوق العميل: ${marketLabel}

المنتجات والأسعار المعتمدة لسوق العميل (استخدم هذه الأسعار بدقة ولا تخترع أي سعر غير موجود):
${JSON.stringify(input.products, null, 2)}

قاعدة المعرفة وسياسات LUSTER:
${JSON.stringify(input.knowledgeBase, null, 2)}

سجل المحادثة:
${historyText}

المطلوب:
- أجب على آخر رسالة من العميل بالعربية الواضحة والمختصرة والمناسبة لرسائل الدردشة.
- إذا سأل العميل عن خصم خاص، أو جملة الجملة بكميات ضخمة، أو تعديل طلب مؤكد، أو سطح حساس مثل الرخام الطبيعي غير المذكور صراحةً كمناسب للمنتج، اجعل shouldEscalateToHuman = true وأخبر العميل بلباقة أنه سيتم تحويله لأحد مسؤولي المبيعات أو أعطه التوجيه من قاعدة المعرفة.
- إذا كان السؤال واضحاً عن المنتجات أو الأسعار أو الأحجام، أجب بالأسعار الدقيقة حسب سوق العميل وادعُه لتأكيد الطلب (مع تذكير أن الطلب يخضع لموافقة الإدارة النهائية).`;

  const parsed = await generateJson({ prompt, schema: REPLY_SCHEMA });
  const reply = typeof parsed['reply'] === 'string' ? parsed['reply'].trim() : '';
  if (!reply) {
    throw new Error('EMPTY_AI_REPLY');
  }
  return {
    reply,
    shouldEscalateToHuman: Boolean(parsed['shouldEscalateToHuman']),
    escalationReason: typeof parsed['escalationReason'] === 'string' ? parsed['escalationReason'] : '',
  };
}

let override: SalesReplyGenerator | null = null;

export function setSalesReplyGenerator(generator: SalesReplyGenerator | null): void {
  override = generator;
}

export async function generateSalesReply(input: SalesReplyInput): Promise<SalesReplyOutput> {
  // A human has taken the conversation over: the assistant must stay silent.
  if (input.controlMode === 'human_active' && !input.draftOnly) {
    return { skipped: true, reason: 'HUMAN_ACTIVE' };
  }
  return (override ?? realGenerate)(input);
}
