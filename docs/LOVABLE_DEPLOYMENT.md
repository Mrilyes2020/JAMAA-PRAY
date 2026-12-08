# الاستيراد والنشر على Lovable

## استيراد المصدر

1. استخدم الأرشيف المرفق، أو أنشئ أرشيفًا من الفرع الذي ستنشره. يشمل الأرشيف المصدر وملف القفل والترحيلات والوظائف. افحصه قبل الرفع.

   ```bash
   git archive --format=zip --prefix=JAMAA-PRAY/ -o JAMAA-PRAY.zip HEAD
   ```

2. في لوحة Lovable اختر **Import project to Lovable → Upload code** ثم اختر ZIP. الربط عبر Git sync ينشئ مستودعًا جديدًا عند تفعيله لاحقًا. [استيراد الكود](https://docs.lovable.dev/features/projects/import-project) · [Git sync](https://docs.lovable.dev/integrations/github#can-i-import-an-existing-github-repo-into-lovable)
3. وفق وثائق Lovable، قد تعيد عملية الاستيراد بناء تطبيق Vite في TanStack Start وتستبدل المصادقة تلقائيًا. أعطِ Lovable ملف `LOVABLE_IMPORT_PROMPT.md` مع الاستيراد أو في محادثة المشروع، واطلب الإبقاء على Supabase الخارجي ومحول اسم المستخدم. احتفظ بالكود الأصلي كمرجع عند مراجعة التغييرات. [خطوات الاستيراد الداخلية](https://docs.lovable.dev/features/projects/import-project#what-lovable-does-during-an-import)
4. اربط مشروع Supabase واحدًا تملكه، أو عيّن عنوانه ومفتاحه العام في إعدادات مشروع الواجهة. تأكد أن الواجهة وCLI ودوال Edge تشير كلها إلى مشروع Supabase نفسه. عند تعذر إبقاء مصادقة JAMAA أو استعادة عملياتها في مشروع Lovable، يبقى نشر بناء Vite المستقل متاحًا على استضافة SPA مع Supabase نفسه. [ربط Supabase](https://docs.lovable.dev/integrations/supabase)

### التأكد من البناء بعد الاستيراد

يعتمد حساب المواقيت على حزمة `adhan@4.4.3` المثبتة في ملف القفل. حافظ على المسارات الجديدة `/app/athkar` و`/app/history` و`/app/lessons` و`/moderator/duties` و`/admin/duties` و`/admin/lessons`.

إذا استمر Lovable في استخدام Vite، استعمل `npm ci` ثم `npm run build`. إذا حوّله إلى TanStack Start، حافظ على مسارات `/app/*` و`/moderator/*` و`/admin/*` و`/display`. شغّل الجزء الذي يعتمد على المتصفح داخل حدود عميل، أو انقل تعريف المسارات والحماية إلى موجه TanStack. تحقق من إعداد متغيرات العميل العامة واترك أسرار Edge خارج الحزمة. حافظ على الروابط العميقة وعناوين `sw.js` وManifest والأيقونات في الجذر. راجع تدفق التسجيل والاسترجاع وRealtime بعد كل تعديل.

## قاعدة البيانات والمصادقة

1. من مجلد المصدر اربط CLI بمرجع مشروع Supabase المقصود، ثم طبّق الترحيلات. يطبّق `supabase db push` ترحيلات الإصدار 1.1 الستة بالترتيب من `20261208000100` إلى `20261208000600`.

   ```bash
   supabase link --project-ref PROJECT_REF
   supabase db push
   supabase functions deploy username-auth --no-verify-jwt
   ```

2. في إعدادات Auth فعّل مزود Email وتأكيد البريد، واترك التسجيل العام مغلقًا. يمر التسجيل عبر `username-auth`. اضبط طول كلمة المرور على ثمانية أحرف على الأقل، واضبط التحقق الآمن لتغييرات كلمة المرور. اضبط تحقق تغيير البريد ليطلب تأكيد البريد الجديد فقط، لأن الهوية الأولية تستخدم نطاقًا داخليًا محجوزًا. اختبر إرسال التأكيد والاسترجاع عبر SMTP في مشروعك.
3. اضبط Site URL على عنوان التطبيق النهائي. اسمح بالمسارين الكاملين `/reset-password` و`/app/profile` على هذا العنوان. في بيئة الاختبار أضف عنوانها الخاص إلى قائمة الروابط المسموحة.
4. أضف `VITE_SUPABASE_URL` و`VITE_SUPABASE_PUBLISHABLE_KEY` لبيئة بناء Vite. استخدم المفتاح العام. اضبط أسرار Edge في Supabase فقط. تحتاج `JAMAA_APP_URL` كرابط التطبيق النهائي، و`JAMAA_RATE_KEY` كقيمة عشوائية طويلة مستقلة، و`JAMAA_PUBLISHABLE_KEY` إذا أردت تحديد المفتاح العام الحديث صراحة. استخدم `JAMAA_EXTRA_ORIGINS` لمعاينات مصرح بها بفواصل، بأصول HTTPS محددة. تضيف Supabase متغيرات الخادم المضمّنة تلقائيًا.
5. أبقِ `private` خارج Exposed Schemas. بعد الترحيلات اختبر صلاحيات RLS ومسارات RPC. في Realtime اسمح بالقنوات الخاصة، وتحقق من أن السياسات القائمة لا تمنح المشاهدة العامة. يفترض التطبيق وجود `realtime.send` في نسخة Supabase المستخدمة. تنشئ الترحيلات سياسة الوصول وتستخدم RLS الذي يفعّله Supabase على جدول الرسائل. [تفويض Realtime](https://supabase.com/docs/guides/realtime/authorization)
6. تحقق من ظهور مهمة `jamaa-maintain` كل دقيقة في Supabase Cron ومن نجاح تشغيلها. تدير المهمة التنبيهات وانتهاء الحالات وحذف السجلات المؤقتة. تحقق أيضًا من ظهور مهمة `jamaa-extras` كل دقيقة ومن نجاح تشغيلها للتذكير بالتكليف وتنظيف بيانات السجل والحلقات. [Supabase Cron](https://supabase.com/docs/guides/cron)
7. تأكد أن استضافة الواجهة تعيد `index.html` للمسارات مثل `/app/prayer/…` في وضع SPA، وتخدم `sw.js` والـManifest والأيقونات على HTTPS. أعد البناء إذا غيّرت متغيرات Vite.

## Web Push الاختياري

1. أنشئ زوج VAPID بأداة `web-push` على بيئة إدارة موثوقة. ضع المفتاح العام في `VITE_JAMAA_VAPID_PUBLIC` وفي السر `JAMAA_VAPID_PUBLIC`. خزّن `JAMAA_VAPID_PRIVATE` و`JAMAA_VAPID_SUBJECT` و`JAMAA_PUSH_WORKER_KEY` العشوائي في أسرار Edge.
2. انشر `push-worker` باستخدام `--no-verify-jwt`. تتحقق الوظيفة من سر عامل الإرسال. في Supabase Vault أضف عنوان Edge Function الكامل باسم `jamaa_push_url` والسر نفسه باسم `jamaa_push_worker_key`. نفّذ `scripts/setup-push.sql` من SQL Editor.
3. على Android تعتمد الميزة على دعم المتصفح وإذن المستخدم. على iOS/iPadOS يدعم المسار المقصود تطبيق الويب المضاف إلى الشاشة الرئيسية من Safari على الأجهزة المتوافقة بدءًا من 16.4. اختبر جهازين حقيقيين. تستمر إشعارات التطبيق الداخلية عند غياب إعداد Web Push. [دعم Web Push على iOS](https://webkit.org/blog/13966/web-push-for-web-apps-on-ios-and-ipados/)

## إتاحة التطبيق للطلاب

1. اتبع [دليل الإدارة](ADMIN_GUIDE.md) لإنشاء الإقامة والمصلى، وإصدار الدعوة وتعيين المالك مديرًا.
2. احفظ أول أسبوع كمسودة. تحقق من المواعيد والأذان بتوقيت الجزائر وانشره.
3. جرّب التسجيل والدخول والاسترجاع بهويات اختبار. افتح جلسات منفصلة لطالبين ومشرف ومدير لتجربة الحالات والأعداد، وانقطاع الاتصال، والإلغاء وتعديل الموعد. تحقق من الفصل بين الإقامات ومن إيقاف الحسابات.
4. انشر التطبيق بعد النجاح. افتح صفحة إدارة QR من النطاق النهائي، ونزّل الرمزين وتحقق من وجهتهما قبل الطباعة.

## بوت تلغرام الاختياري

البوت دالة Edge في Supabase ولا يحتاج استضافة في Lovable. اتبع [دليل بوت تلغرام](TELEGRAM_BOT.md) لنشر `telegram-bot` وضبط أسراره. لإظهار زر فتح البوت في الإعدادات، أضف `VITE_TELEGRAM_BOT` إلى متغيرات بناء الواجهة.
