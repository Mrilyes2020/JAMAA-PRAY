# اختبارات جماعة

يضم المشروع اختبارات Vitest وTesting Library لمنطق التوقيت وحالات الحضور وصفحتي التعريف والدخول. يستخدم Playwright متصفح Chromium ومحاكاة شاشة الهاتف لواجهة RTL والتنقل والتحكم باللوحة. تحتوي Supabase على اختبارات pgTAP لعزل الصلاحيات ودورة الصلاة والأعداد.

```bash
npm ci
npm run lint
npm run typecheck
npm run test
npm run build
npx playwright install chromium
npm run test:e2e
```

يمكن توجيه Playwright إلى نسخة اختبار منشورة بضبط `JAMAA_E2E_URL`. اضبط `JAMAA_E2E_USERNAME` و`JAMAA_E2E_PASSWORD` لحساب اختبار لتشغيل مسار استمرار الجلسة والخروج. اختبارات قاعدة البيانات تعمل في Supabase منفصلة باستعمال `supabase test db`. إعداد GitHub Actions يشغل مجموعة الواجهة وقاعدة البيانات عند الدفع.

قبل الإنتاج اختبر في بيئة Supabase مستقلة التسجيل برمز مؤقت، التسجيل المتزامن باسم واحد، الاسترجاع عبر SMTP، تعارض عمليات الإشراف، وصول تغييرات Realtime لطالبين، بدء الصلاة وإنهاءها، الإلغاء وإعادة الجدولة والإشعارات والاحتفاظ بالبيانات. تحقق من Web Push بالجهاز الحقيقي إذا فُعّل.
