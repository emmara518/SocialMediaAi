# HANDOFF — SocialMediaAi

آخر تحديث: 2026-12-20 03:05 (EET). الحالة: منشور وشغال على production، والشغل الواقف كله عند محمد مش عند الكود.

## 1) الحالة الحية

| البند | القيمة |
| --- | --- |
| الدومين | https://socialmediaai-henna.vercel.app (الـ`-henna` دائمة) |
| المشروع على Vercel | `socialmediaai` داخل فريق `egypthub` (Hobby) |
| الفرع | `feat/v1` — `main` مالمسش ومش بيتنشر منه |
| قاعدة البيانات | Supabase Postgres (Session pooler، `sslmode=require`) |
| الدخول الحالي | `admin` + باسورد قوي (٢٨ حرف) في الخزنة — الباسورد القصير للمعاينة اتشال |
| النشر | build واحد لكل دفعة عبر Vercel API (`target=production` + `sha` محدد) |
| الاختبارات | `npm run db:verify` = 190 PASS / 0 FAIL |

## 2) اللي اتعمل ومتحقق منه

- **تسجيل الدخول:** شغال على production. `POST /api/login` = 200، `/api/me` بالكوكي = 200، `/api/bootstrap` = 200.
- **عيبان قديمان اتصلحوا:** (أ) `pg` 8.x كان بيعامل `sslmode=require` كـ`verify-full` فشهادة Supabase كانت بترجع `SELF_SIGNED_CERT_IN_CHAIN` قبل أي query — دلوقتي TLS شغال بدون CA pinning إلا لو `verify-full` اتطلب صريح (`server/db.ts`). (ب) الـ17 handler الـasync في `server.ts` مكانوش بيمرّروا الأخطاء، فأي فشل كان بيهنج الريكوست بلا رد — كلهم بقوا على `asyncHandler`، و`errorHandler` بيرجع JSON 500.
- **اختبار الاتصال الحقيقي:** `db:verify` بقى بيفتح اتصال حقيقي من `DATABASE_URL` (`verifyLiveConnection`)، واختبار سلبي أكد إنه بيفشل (`exit 1`) لو الباسورد غلط.
- **الذكاء الاصطناعي:** `AI_PROVIDER=gemini` و`AI_MODEL=gemini-3.5-flash-lite` و`GEMINI_API_KEY` على production. `/api/ai-social-assist` و`/api/ai-sales-reply` و`/api/ai-strategist` كلهم 200 بمحتوى.
- **الموديل الافتراضي كان غلط:** `gemini-4-hydrogen` (مش موجود) → بقى `gemini-3.5-flash-lite`. و`gemini-2.5-flash` جوجل بترفضه: «no longer available to new users».
- **شاشة التكاملات:** 10 أقسام → 4، 17 مصطلح تقني → 0، وكل حالة من 6 ليها كلام وزرار واحد (`src/components/MetaConnectCard.tsx`).
- **حالات الربط:** `not_configured` / `disconnected` / `connecting` / `expired` / `no_pages` / `connected` / `failed`. «منتهية» بقت تفرق عن «مش متوصل» عن طريق `hasExpiredMetaSession` + `sessionExpired` في `/api/integrations/meta/status`.
- **مهلة الربط:** محاولة ما تردش عليها ميتا بتقفل بعد 30 ثانية وتطلع «الربط مكتملش» بزرار «جرّب تاني».
- **صفحة الرجوع:** مابقتش تعرض نص ميتا الخام؛ رسالة عربية واحدة، والسبب بيتسجل `[meta-oauth] callback failed`.
- **المحادثة محفوظة:** `/api/strategist/chat` (GET/POST) على Postgres لكل حساب. قياس فعلي: رسالتين من المتصفح + reload كامل → 4/4 رسايل رجعت بالترتيب. مفيش أي route للحذف ولا كود بيمسح.
- **الأيقونة:** الروبوت 3D في الهيدر جنب الجرس (مش عايم)، فمش بيغطي أي محتوى.
- **النشر:** previews مقفولة (`Ignored Build Step → Only build production`)، والنشر من الـAPI بتوكن مخصص للمشروع.

## 3) المفاتيح والبيئة

كلها في **الخزنة**، ومفيش أي سر في الريبو (`.env` مش موجود، و`.env.example` فاضي من القيم):

| المدخل في الخزنة | الاستخدام |
| --- | --- |
| `Vercel API - SocialMediaAi` | نشر production من الـAPI + تعديل env |
| `GitHub PAT — SocialMediaAi deploy` | push على `feat/v1` فقط |
| `Gemini API Key - SocialMediaAi` | قيمة `GEMINI_API_KEY` |
| `SocialMediaAi admin — luster panel` | باسورد الأدمن القوي (للتبديل بعد المعاينة) |

env على Vercel (production): `DATABASE_URL`, `SESSION_SECRET`, `APP_URL`, `AI_PROVIDER`, `AI_MODEL`, `GEMINI_API_KEY`. **لسه ناقص:** `META_APP_ID`, `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN`.

## 4) النشر — الخطوات الصحيحة

```bash
# 1) قاعدة البيانات أولًا لو فيه تغيير schema
DATABASE_URL='<production>' npm run db:migrate

# 2) فحص محلي
npm run typecheck && npm run build && DATABASE_URL='<production>' npm run db:verify

# 3) push على feat/v1 (توكن GitHub من الخزنة)

# 4) نشر production عبر API (توكن Vercel من الخزنة)
curl -X POST "https://api.vercel.com/v13/deployments?teamId=egypthub&forceNew=1" \
  -H "Authorization: Bearer <token>" -H 'Content-Type: application/json' \
  -d '{"name":"socialmediaai","target":"production","gitSource":{"type":"github","org":"emmara518","repo":"SocialMediaAi","ref":"feat/v1","sha":"<full sha>"}}'
```

**قاعدة:** أي تغيير في `server/schema.sql` لازم يتنفذ على production قبل/مع النشر، وإلا المسار الجديد بيرجع 500. حصل فعلًا مع `/api/strategist/chat`.

## 5) الواقف عند محمد

1. **موافقة على الروبوت المصقول** (`advisor-robot-v2.svg` مرفق في المحادثة، قبل/بعد على 40px و68px). الموافقة = كوميت + build واحد.
2. **تطبيق ميتا:** إضافة رقمه في Accounts Center من موبايله (الـSMS مجاش من المتصفح). بعده: `META_APP_ID`/`META_APP_SECRET`/`META_WEBHOOK_VERIFY_TOKEN` → نشر → ربط الصفحة → أول رسالة حقيقية.
3. ~~تبديل باسورد المعاينة~~ — **اتعمل 2026-12-20 03:02**: `admin/admin` = 401، والباسورد الجديد = 200، والـ`/api/me` بيرجّع الأدمن. الباسورد في الخزنة (عنصر `SocialMediaAi admin — luster panel`)، ومفيش `ALLOW_WEAK_ADMIN_PASSWORD` في env الإنتاج.
4. **الكوتة:** ~20 build متبقي. كل دفعة = 1.

## 6) حالات متجربتش

| الحالة | الحالة الحقيقية |
| --- | --- |
| مش متوصل / مفيش إعداد | متجربة على production بلقطات |
| الصلاحية انتهت | متجربة صناعيًا على مستوى الـAPI (صف `meta_sessions` منتهي ثم اتمسح) — **مش على الشاشة** |
| بيسأل صلاحية / رجوع من غير إكمال / حساب بدون صفحة | **متجربتش** — محتاجة تطبيق ميتا |

## 7) حاجات معروفة، مش عيوب مفتوحة

- `POST /api/logout` بيرد 200 بدون جلسة — مقصود (بيمسح كوكي مش موجود)، والـprobe بيعتبره public by design.
- `scripts/security-probe.mjs` بيكتب في قاعدة البيانات المستهدفة — **ما يشتغلش على production** (التحذير مكتوب في أول الملف).
- الداشبورد والمحادثات فيها بيانات seed تجريبية، مش قنوات حقيقية.
