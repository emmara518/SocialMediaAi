# دليل النشر — SocialMediaAi v1

صفحة واحدة. من «التوكن وصل» لحد «الشاشة شغالة». الأمر الواحد في الآخر.

## المسار (أ) — GitHub integration، من غير توكن Vercel (المسار المفضّل)

الفكرة: الريبو بيتوصل بـVercel مرة واحدة من لوحة Vercel، وبعدها **كل push بيعمل deploy لوحده**. مفيش توكن Vercel ولا كود تحقق.

**مرة واحدة، في لوحة Vercel (يدوي، دقيقتين):**

1. vercel.com → **Add New → Project → Import Git Repository** → اختار `emmara518/SocialMediaAi`.
2. Framework Preset: **Vite**. Build: `npm run build`. Output: `dist`. Install: `npm install`.
3. **Settings → Git → Production Branch = `feat/v1`** (مش main — ده قيد على المشروع).
4. **Settings → Environment Variables** (production + preview):

```
DATABASE_URL      نص اتصال Session pooler (SSL)
SESSION_SECRET    ٦٤ حرف عشوائي
ADMIN_EMAIL       emmara518@gmail.com
ADMIN_PASSWORD    من /downloads/sma-secrets/admin-password.txt
APP_URL           https://socialmediaai.vercel.app
META_APP_ID / META_APP_SECRET / GEMINI_API_KEY   (اختياري)
```

**بعد كده، الأمر الواحد (لما محمد يقول نفّذ):**

```bash
cd /downloads/sma && GITHUB_TOKEN='<توكن GitHub بصلاحية repo>' ./scripts/push.sh
```

بيدفع `feat/v1` بس على ريبو محمد بس، وبيمنع نفسه من `main` ومن أي ريبو تاني، وبيرفض شجرة وسخة، وبيكتب snapshot قبل الدفع. بعده Vercel بيبني وينشر لوحده — راقب Deployments.

للمعاينة بدون دفع: `./scripts/push.sh --dry-run` بيوريك الكوميتات اللي هتتبعت.

## المسار (ب) — توكن Vercel (لو الـintegration مش متاح)

```bash
cd /downloads/sma && VERCEL_TOKEN='<التوكن>' ./scripts/deploy.sh
```

بيعمل نفس الخطوات بس من الـAPI: push → إنشاء/إيجاد المشروع → ضبط الـenv → deploy → استنى READY → فحوصات حية. محتاج توكن Vercel، وده اللي بيقفل على كود تحقق على الإيميل.

## اللي لازم يكون موجود قبل ما تنفذ

| الحاجة | فين | لو مش موجودة |
| --- | --- | --- |
| توكن Vercel (Full Account) | في الأمر فوق | من vercel.com/account/tokens — بيحتاج كود تحقق على إيميل الحساب |
| `database-url.txt` (Session pooler) | `/downloads/sma-secrets/` | موجود |
| `session-secret.txt` | `/downloads/sma-secrets/` | موجود |
| `admin-password.txt` | `/downloads/sma-secrets/` | السكربت بيولّد واحد جديد ويكتبه في الداتابيز لوحده |
| `META_APP_ID` / `META_APP_SECRET` | متغيرات بيئة قبل التنفيذ | اختياري: من غيرهم صفحات ميتا بتفضل مفصولة والباقي شغال |
| `GEMINI_API_KEY` | متغير بيئة | اختياري: من غيره المستشار الحتمي شغال والـAI بيرجع 503 |

## الخطوات بالترتيب (اللي السكربت بينفذه)

**١) تحقق مسبق.** لازم الفرع `feat/v1` وشجرة نظيفة. السكربت بيعمل snapshot bundle في `/downloads/socialmediaai-deploy-<sha>.bundle` قبل أي حاجة — لو النشر فشل، الشغل محفوظ.

**٢) push على `feat/v1` بس.** `git push <repo> feat/v1`. **مفيش push على `main` ولا على أي ريبو تاني** — ده قيد صريح من محمد. الـremote مش متخزّن في الإعدادات؛ التوكن بيتقرأ من المتغير.

**٣) Vercel.** بيدوّر على مشروع اسمه `socialmediaai`؛ لو مش موجود بينشئه مربوط بريبو GitHub. بعدها بيضبط المتغيرات (production + preview):

```
DATABASE_URL      ← نص الاتصال (Session pooler، SSL)
SESSION_SECRET    ← ٦٤ حرف عشوائي
ADMIN_EMAIL       ← emmara518@gmail.com
ADMIN_PASSWORD    ← من الملف (أو المولّد)
APP_URL           ← https://socialmediaai.vercel.app
META_APP_ID / META_APP_SECRET / GEMINI_API_KEY  ← لو موجودين
```

وبعدها بيعمل deployment من الفرع `feat:v1` ويستنى لحد `READY` (٤٠ محاولة × ٥ ثواني).

**٤) فحص بعد النشر.** أربع نداءات لازم تطلع بالأكواد دي بالظبط:

| النداء | المتوقع |
| --- | --- |
| `GET /api/me` بدون جلسة | 401 |
| `POST /api/webhooks/meta` بدون توقيع | 403 |
| `GET /` | 200 |
| `POST /api/login` ببيانات الأدمن | 200 |

لو الأربعة عدّوا: البانل شغال، الويبهوك مقفول، والجلسة بتشتغل. الفحص الكامل راوت-براوت:

```bash
node scripts/security-probe.mjs https://socialmediaai.vercel.app emmara518@gmail.com "$(cat /downloads/sma-secrets/admin-password.txt)"
```

## بعد النشر — ٣ حاجات في الترتيب

1. **افتح الشاشة واتأكد بالعين** على الموبايل: سجّل دخول → «تقرير المستشار». لو ظهرت «اللي مش متأكد منه» والأرقام، يبقى الداتابيز والـAPI والواجهة واصلين. (لو الحقول ناقصة هتقول «غير متاح» — ده صح، مش عطل.)
2. **حدّث الإدخال في الخزنة** لو السكربت ولّد باسورد جديد:
   ```bash
   tools vault update --kind login --name 'SocialMediaAi admin — luster panel' --password-path /downloads/sma-secrets/admin-password.txt
   ```
   الأمر بيرجّع `copy_url` — ده لينك محمد الوحيد للباسورد (٧ أيام).
3. **ارجع للـwebhook في ميتا**: حط `https://socialmediaai.vercel.app/api/webhooks/meta` كـCallback URL مع نفس `META_VERIFY_TOKEN`، واشترك على `messages` و`comments`. من غير الخطوة دي الرسائل مش هتوصل.

## دخول المعاينة المؤقت

المعاينة بتشتغل بـ`ADMIN_EMAIL=admin` وباسورد مؤقت قصير، ومعاه `ALLOW_WEAK_ADMIN_PASSWORD=true`. الباسورد مش مكتوب هنا ولا في أي ملف في الريبو.

**قبل مشاركة لينك الموقع:**

```
ADMIN_EMAIL=admin NEW_ADMIN_PASSWORD='<الباسورد القوي>' npx tsx scripts/set-admin-password.ts
```

بعدها شيل `ALLOW_WEAK_ADMIN_PASSWORD` من env، أعد نشر production، وجرّب:

```
curl -s -o /dev/null -w '%{http_code}\n' -X POST -H 'Content-Type: application/json' \
  -d '{"email":"admin","password":"<الباسورد القوي>"}' https://socialmediaai-henna.vercel.app/api/login
```

لازم يرجع `200`.

## قاعدة إلزامية: قاعدة البيانات قبل الكود

أي تغيير في `server/schema.sql` (عمود جديد، جدول، فهرس) **لازم يتنفذ على قاعدة production قبل أو مع النشر**، وإلا المسار الجديد بيرجع 500 وهو منشور:

```bash
DATABASE_URL='<نص اتصال production>' npm run db:migrate
```

السكربت idempotent (`create table if not exists` / `add column if not exists`) فتكراره آمن. حصل فعلًا: `/api/strategist/chat` رجع 500 أول نشر لأنه كان محتاج عمود `user_email` لسه ما اتنفذش على Supabase.

## لو حصلت مشكلة

| العرض | السبب المتوقع | التصرف |
| --- | --- | --- |
| `deployment ERROR` | build فشل | شوف اللوج في Vercel؛ الكود بيبني محليًا بـ`npm run build` فالمشكلة غالبًا env ناقص |
| كل `/api` بيرجع 500 أو الطلب بيهنج | الاتصال بقاعدة البيانات فشل | `server/db.ts` بيحوّل `sslmode=require` لـTLS من غير تثبيت الـCA (pg 8.x بيعامله كـ`verify-full` ويرفض شهادة الـpooler). لو لسه بيفشل: راجع `DATABASE_URL` نفسه (host/باسورد) وشوف لوج الدالة |
| `MISSING_ADMIN_CREDENTIALS` في اللوج | `ADMIN_EMAIL`/`ADMIN_PASSWORD` مش مضبوطين | السكربت بيضبطهم؛ راجع إن الـenv اتحفظ على production |
| 401 على كل حاجة بعد تسجيل دخول ناجح | `APP_URL` مش مطابق للدومين الفعلي فالكوكي مش بيتبعت | ظبط `APP_URL` وأعد النشر |
| الكوتة خلصت | ١٠٠ نشر/٢٤ ساعة على الحساب | استنى تجديد الـ٢٤ ساعة؛ السكربت بيوقف قبل ما يحرق محاولة |

## الرجوع للنسخة السابقة

في Vercel: Deployments → النسخة الشغالة اللي قبلها → «Promote to Production». أو من الـAPI:

```bash
curl -sS -X POST -H "Authorization: Bearer $VERCEL_TOKEN" \
  https://api.vercel.com/v9/projects/socialmediaai/rollback/<deployment-id>
```

الداتابيز مش بتترجع مع النشر — migrations كلها `if not exists` و`add column if not exists`، فالنشر والرجوع مابيكسروش البيانات.

---

## إضافة مستخدم تاني للوحة (بدون مشاركة باسورد)

اللوحة فيها دورين: `admin` (المالك — الوحيد اللي يقدر يضيف ناس) و`operator` (يشغّل المحل: منتجات، طلبات، محادثات، نشر). التطبيق مفيهوش أي endpoint حذف، فالفارق الوحيد بين الدورين دلوقتي هو إضافة المستخدمين.

الإضافة لازم تكون من **جلسة أدمن**، مش من برّه:

```bash
# 1) سجّل دخول الأدمن وخذ الكوكي
curl -s -c /tmp/luster.cookies -X POST 'https://socialmediaai-henna.vercel.app/api/login' \
  -H 'Content-Type: application/json' \
  -d '{"email":"<ADMIN_EMAIL>","password":"<ADMIN_PASSWORD>"}'

# 2) أضف المستخدم الجديد
curl -s -b /tmp/luster.cookies -X POST 'https://socialmediaai-henna.vercel.app/api/users' \
  -H 'Content-Type: application/json' \
  -H 'Origin: https://socialmediaai-henna.vercel.app' \
  -d '{"email":"person@example.com","password":"<كلمة مرور ١٠ حروف على الأقل>","role":"operator"}'

# 3) اتأكد من القائمة
curl -s -b /tmp/luster.cookies 'https://socialmediaai-henna.vercel.app/api/users'
```

- الباسورد بيتخزّن scrypt بملح عشوائي، ومش بيترجع في أي رد ولا بيتكتب في اللوج.
- كل حد بحسابه — عشان أثر «مين عمل إيه» يفضل موجود.
- `role` لو مش مبعوت بيبقى `operator`.
- تغيير باسورد حساب موجود: `scripts/set-admin-password.ts` (بيشتغل على أي مستخدم بنفس البريد).
