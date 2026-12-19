# LUSTER — مساعد المبيعات الذكي

لوحة إدارة مبيعات عربية (RTL، موبايل أولاً) لعلامة LUSTER: محادثات العملاء مع رد ذكي، طلبات باعتماد المالك، منتجات ومصفوفة أسعار (تجزئة / جملة / جملة الجملة × مصر والسعودية)، قاعدة معرفة، مستشار استراتيجي، و«Social Hub» للتعليقات والنشر على فيسبوك وإنستجرام.

## الستاك

- **الواجهة:** React 19 + Vite + Tailwind 4 + lucide + react-hook-form
- **الخادم:** Express 4 في `server.ts` (يخدم الـAPI، وفي الإنتاج يخدم `dist/` أيضاً)
- **الذكاء الاصطناعي:** `@google/genai` — موديل `gemini-4-hydrogen`

## التشغيل

```bash
npm install
cp .env.example .env      # ثم املأ القيم
npm run dev               # http://localhost:3000
```

`npm run build` ينتج `dist/`، و`npm start` يشغّل الخادم على `dist/` في وضع الإنتاج.
`npm run typecheck` يفحص الأنواع.

## متغيرات البيئة

| المتغير | الغرض |
| --- | --- |
| `GEMINI_API_KEY` | كل مسارات الذكاء الاصطناعي |
| `APP_URL` | أصل الموقع العام — يُستخدم في redirect الـOAuth وفي فحص الـOrigin |
| `META_APP_ID` + `META_APP_SECRET` | OAuth ميتا وتحقّق توقيع الويب هوك |
| `META_WEBHOOK_VERIFY_TOKEN` | تحقق اشتراك الويب هوك |
| `WHATSAPP_PHONE_NUMBER_ID` + `WHATSAPP_ACCESS_TOKEN` | واتساب Cloud API بدون OAuth |
