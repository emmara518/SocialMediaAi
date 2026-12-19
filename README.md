# LUSTER — مساعد المبيعات الذكي

لوحة إدارة مبيعات عربية (RTL، موبايل أولاً) لعلامة LUSTER: محادثات العملاء مع رد ذكي، طلبات باعتماد المالك، منتجات ومصفوفة أسعار (تجزئة / جملة / جملة الجملة × مصر والسعودية)، قاعدة معرفة، مستشار استراتيجي، و«Social Hub» للتعليقات والنشر على فيسبوك وإنستجرام.

## الستاك

- **الواجهة:** React 19 + Vite + Tailwind 4 + lucide + react-hook-form
- **الخادم:** Express 4 في `server.ts` (يخدم الـAPI، وفي الإنتاج يخدم `dist/` أيضاً)
- **الذكاء الاصطناعي:** `@google/genai` — موديل `gemini-3.5-flash-lite`
- **قاعدة البيانات:** Postgres (Supabase) عبر `pg` — المخطط في `server/schema.sql`

## النشر

الإنتاج على Vercel من ريبو GitHub (`emmara518/SocialMediaAi`)، والتطبيق بيشتغل كـserverless function من `api/index.ts` والـSPA من `dist/`.

- **الدومين الإنتاجي:** https://socialmediaai-henna.vercel.app (لاحقة `-henna` جزء من الاسم، مش مؤقتة)
- **الفرع:** الشغل على `feat/v1`. فرع الإنتاج في Vercel **مش** بيتغيّر على خطة Hobby، فالنشر بيتم بـ**Promote to Production** لأي deployment للفرع.
- **الأسرار:** كلها environment variables على Vercel (`DATABASE_URL`, `SESSION_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `APP_URL`, و`META_APP_ID`/`META_APP_SECRET`/`GEMINI_API_KEY` لما تتوفر). مفيش سر في الريبو.
- **تغيير باسورد الأدمن:** `scripts/set-admin-password.ts` — أمر صريح. تشغيل السيرفر ما بيغيّرش باسورد موجود.
- **الخطوات الكاملة وفحص ما بعد النشر:** `docs/deploy.md`.

## التشغيل

```bash
npm install
cp .env.example .env      # ثم املأ القيم
npm run db:migrate        # ينشئ الجداول
npm run db:seed           # بيانات تجريبية من src/data/mockRepository.ts (اختياري، مرة واحدة)
npm run dev               # http://localhost:3000
```

`npm run build` ينتج `dist/`، و`npm start` يشغّل الخادم على `dist/` في وضع الإنتاج.

## متغيرات البيئة

| المتغير | إلزامي | الغرض |
| --- | --- | --- |
| `DATABASE_URL` | نعم | اتصال Postgres. أضف `sslmode=require` لـSupabase |
| `APP_URL` | نعم | أصل الموقع العام. يُستخدم في redirect الـOAuth وفي فحص الـOrigin، ولازم يطابق الدومين بالحرف |
| `ADMIN_EMAIL` + `ADMIN_PASSWORD` | نعم | حساب الإدارة الوحيد؛ يُنشأ عند الإقلاع لو مش موجود، والباسورد بيتغيّر بأمر صريح بس (`scripts/set-admin-password.ts`) — 10 أحرف على الأقل |
| `ALLOW_WEAK_ADMIN_PASSWORD` | للمعاينة | `true` بيسمح بباسورد أقصر من 10 أحرف. مطلوب لدخول المعاينة المؤقت بس — **لازم يترجع فاضي/`false` مع تغيير الباسورد قبل مشاركة اللينك** |
| `AI_PROVIDER` | نعم | `gemini` أو `openrouter` أو `groq` — كل نداءات الذكاء الاصطناعي تعدي على adapter واحد |
| `AI_MODEL` | نعم | موديل المزوّد المختار (افتراضي `gemini-3.5-flash-lite` لـgemini) |
| `GEMINI_API_KEY` / `OPENROUTER_API_KEY` / `GROQ_API_KEY` | للذكاء الاصطناعي | مفتاح المزوّد المختار. من غيره اللوحة تعمل والردود الآلية تتوقف برسالة واضحة |
| `SESSION_SECRET` | نعم | 16 حرفاً على الأقل؛ يشتق المفتاح الذي يشفّر توكنات ميتا المخزّنة |
| `META_APP_ID` + `META_APP_SECRET` | للربط | OAuth ميتا وتحقّق توقيع الويب هوك |
| `META_WEBHOOK_VERIFY_TOKEN` | للويب هوك | تحقق اشتراك الويب هوك |
| `WHATSAPP_PHONE_NUMBER_ID` + `WHATSAPP_ACCESS_TOKEN` | اختياري | واتساب Cloud API بدون OAuth |

### دخول المعاينة المؤقت

المعاينة الحالية لمحمد بتستخدم اسم مستخدم قصير (`ADMIN_EMAIL=admin`) مع باسورد مؤقت قصير، وده شغّال بس عشان `ALLOW_WEAK_ADMIN_PASSWORD=true`.

**قبل ما لينك الموقع يتشارك مع أي حد:**

1. غيّر الباسورد لأمر قوي: `ADMIN_EMAIL=admin NEW_ADMIN_PASSWORD=... npx tsx scripts/set-admin-password.ts`
2. شيل `ALLOW_WEAK_ADMIN_PASSWORD` من env (أو خليه `false`).
3. أعد نشر production، وجرّب الدخول بالباسورد الجديد.
4. لو حبيت ترجع لإيميل محمد بدل `admin`: غيّر `ADMIN_EMAIL` واعمل row جديد بنفس الأمر.

الباسورد المؤقت نفسه مش مكتوب في الريبو ولا في أي تقرير — مكانه عند محمد والخزنة.

الخادم لا يقلع بدون `DATABASE_URL`: كل الحالة في Postgres، لا توجد حالة في ذاكرة العملية.

## الحلقة (الويب هوك → رد آلي)

رسالة عميل على ماسنجر/إنستجرام/واتساب → الويب هوك يتحقق من التوقيع → تُحفظ المحادثة والرسالة في Postgres → لو المحادثة على `ai` والرد الآلي مفعّل، يتولّد رد من كتالوج الأسعار الحقيقي → يُرسل عبر Graph API من الحساب المربوط → يُحفظ الرد. أي حالة مش واضحة (خصم، تعديل طلب، سطح حساس، مزوّد AI مش متظبط، فشل إرسال) تحوّل المحادثة لتدخل بشري بدل التخمين. رد الموظف من شاشة المحادثة بيتبعت لميتا فعلاً.

توكنات الحسابات المربوطة تُخزَّن مشفّرة (AES-256-GCM بمفتاح من `SESSION_SECRET`) في `meta_connections`، لأن الويب هوك بيشتغل من غير جلسة أدمن.

## كيف تقرأ الواجهة البيانات

`src/services/lusterStore.tsx` هو نقطة واحدة: يملأ نفسه من `GET /api/bootstrap`، وكل إجراء يكتب عبر `src/services/apiClient.ts`. الكتابة تُطبَّق محلياً أولاً لتبقى الواجهة سريعة، ثم تُستبدل بردّ الخادم. `src/data/mockRepository.ts` بقي للـseed فقط.

## التحقق

```bash
npm run typecheck
npm run db:verify   # يشغّل المخطط والتطبيق كامل على Postgres داخل WASM (pglite) — لا يحتاج قاعدة حقيقية
```

`db:verify` يغطي: المخطط، الـauth، ثبات الجلسة على نسخة خادم تانية، مسارات البيانات، ورفض الويب هوك غير الموقّع.

## النشر على Vercel

- `api/index.ts` يصدّر تطبيق Express، و`vercel.json` يوجّه `/api/*` و`/auth/callback` إلى الدالة والباقي إلى `dist/`.
- `APP_URL` = الدومين العام بالحرف، وإلا كل الطلبات المعدِّلة تُرفض بفحص الـOrigin.
- عنوان الويب هوك في لوحة ميتا: `https://<domain>/api/webhooks/meta`
- عنوان العودة في OAuth: `https://<domain>/auth/callback`

## الأمان

- كل `/api/*` محمي بجلسة إدارة، ما عدا `/api/webhooks/meta` و`/api/login`.
- توقيع الويب هوك إلزامي: بدون `META_APP_SECRET` تُرفض كل الأحداث (fail-closed).
- جلسات ميتا وأكواد OAuth وأحداث الويب هوك في Postgres، فلا تفقدها إعادة التشغيل ولا تفرّق بين النسخ.
