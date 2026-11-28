# الاستيراد والنشر على Lovable

## استيراد المصدر

1. استخدم الأرشيف المرفق، أو أنشئ أرشيفًا من الفرع الذي ستنشره. يشمل الأرشيف المصدر وملف القفل والترحيلات والوظائف. افحصه قبل الرفع.

   ```bash
   git archive --format=zip --prefix=JAMAA-PRAY/ -o JAMAA-PRAY.zip HEAD
   ```

2. في Lovable استخدم **Upload code** واختر ZIP. تستورد هذه العملية نسخة من الكود إلى مشروع جديد. الربط عبر Git sync ينشئ مستودعًا جديدًا عند تفعيله لاحقًا. [وثائق Lovable](https://docs.lovable.dev/integrations/github#can-i-import-an-existing-github-repo-into-lovable)
3. اربط المشروع بمشروع Supabase واحد تملكه. إذا ظهر Backend تلقائي أثناء الاستيراد، تأكد من أن متغيرات التطبيق وCLI ودوال Edge تشير كلها إلى مشروع Supabase نفسه قبل نقل أي بيانات. [ربط Supabase](https://docs.lovable.dev/integrations/supabase)

## قاعدة البيانات والمصادقة

1. من مجلد المصدر اربط CLI بمرجع مشروع Supabase المقصود، ثم طبّق الترحيلات.

   ```bash
   supabase link --project-ref PROJECT_REF
   supabase db push
   supabase functions deploy username-auth --no-verify-jwt
   ```

2. في إعدادات Auth فعّل مزود Email وتأكيد البريد، واترك التسجيل العام مغلقًا. يمر التسجيل عبر `username-auth`. اضبط طول كلمة المرور على ثمانية أحرف على الأقل، واضبط التحقق الآمن لتغييرات كلمة المرور. اضبط تحقق تغيير البريد ليطلب تأكيد البريد الجديد فقط، لأن الهوية الأولية تستخدم نطاقًا داخليًا محجوزًا. اختبر إرسال التأكيد والاسترجاع عبر SMTP في مشروعك.
3. اضبط Site URL على عنوان التطبيق النهائي. اسمح بالمسارين الكاملين `/reset-password` و`/app/profile` على هذا العنوان. في بيئة الاختبار أضف عنوانها الخاص إلى قائمة الروابط المسموحة.
4. أضف `VITE_SUPABASE_URL` و`VITE_SUPABASE_PUBLISHABLE_KEY` لبيئة بناء Vite. استخدم المفتاح العام. اضبط أسرار Edge في Supabase فقط. تحتاج `JAMAA_APP_URL` كرابط التطبيق النهائي، و`JAMAA_RATE_KEY` كقيمة عشوائية طويلة مستقلة، و`JAMAA_PUBLISHABLE_KEY` إذا أردت تحديد المفتاح العام الحديث صراحة. استخدم `JAMAA_EXTRA_ORIGINS` لمعاينات مصرح بها بفواصل، بأصول HTTPS محددة. تضيف Supabase متغيرات الخادم المضمّنة تلقائيًا.
5. أبقِ `private` خارج Exposed Schemas. بعد الترحيلات اختبر صلاحيات RLS ومسارات RPC. في Realtime اسمح بالقنوات الخاصة، وتحقق من أن السياسات القائمة لا تمنح المشاهدة العامة. يفترض التطبيق وجود `realtime.send` في نسخة Supabase المستخدمة. [تفويض Realtime](https://supabase.com/docs/guides/realtime/authorization)
6. تحقق من ظهور مهمة `jamaa-maintain` كل دقيقة في Supabase Cron ومن نجاح تشغيلها. تدير المهمة التنبيهات وانتهاء الحالات وحذف السجلات المؤقتة. [Supabase Cron](https://supabase.com/docs/guides/cron)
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
