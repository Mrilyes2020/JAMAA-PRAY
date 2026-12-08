import { ArrowLeft, BellRing, CalendarDays, ChevronDown, Clock3, Footprints, MapPin, ShieldCheck, UsersRound } from 'lucide-react'
import { Link, Outlet } from 'react-router-dom'
import { buttonClass, Heading } from '../components/ui'

export function Brand() {
  return <Link to="/" className="brand" aria-label="جماعة، الصفحة الرئيسية"><img src="/icons/logo.svg" width="45" height="45" alt="" />
    <span>جماعة <small>JAMAA</small></span></Link>
}
export function PublicFrame() {
  return <>
    <header className="public-header"><nav className="wrap navigation" aria-label="التنقل الرئيسي">
      <Brand /><div className="public-actions">
        <Link className="desktop-link" to="/#how">كيف يعمل؟</Link>
        <Link className={buttonClass('ghost')} to="/login">تسجيل الدخول</Link>
        <Link className={buttonClass()} to="/register">إنشاء حساب</Link>
      </div>
    </nav></header>
    <Outlet />
    <footer className="public-footer"><div className="wrap footer-inner"><div><Brand /><p>تنسيق الصلاة في مصلى الإقامة الجامعية</p></div>
      <nav aria-label="روابط مساعدة"><Link to="/#how">عن جماعة</Link><Link to="/help">المساعدة</Link><Link to="/privacy">الخصوصية</Link>
        <Link to="/app/report">الإبلاغ عن مشكلة</Link></nav><small>© {new Date().getFullYear()} جماعة</small></div></footer>
  </>
}
const steps = [
  [CalendarDays, 'اختر الصلاة', 'اطلع على برنامج الصلوات ومواعيد إقامة الجماعة.'],
  [UsersRound, 'أكد نيتك للحضور', 'أخبر زملاءك بأنك تنوي الحضور.'],
  [Footprints, 'أخبرهم أنك في الطريق', 'اضغط على «انتظروني، أنا في الطريق» قبل الموعد.'],
  [MapPin, 'أكد وصولك', 'اضغط على «أنا في المصلى» عند وصولك.'],
] as const
const questions = [
  ['هل استخدام الموقع مجاني؟', 'نعم، استخدام جماعة مجاني.'],
  ['هل يجب إنشاء حساب؟', 'تحتاج إلى حساب مرتبط بإقامتك لتشاهد البرنامج وتنسق مع زملائك.'],
  ['هل يمكنني إلغاء تأكيد حضوري؟', 'نعم، من صفحة الصلاة قبل بدء الجماعة.'],
  ['هل يجب الحجز قبل الذهاب إلى المصلى؟', 'يمكنك الذهاب إلى المصلى في أي وقت. تأكيد الحضور اختياري.'],
  ['هل يعرض الموقع أسماء المصلين؟', 'يشاهد أعضاء الإقامة الأعداد المجمعة، وتظهر لك حالتك أنت فقط.'],
  ['هل الموقع بديل عن المسجد؟', 'جماعة وسيلة لتنسيق مواعيد مصلى الإقامة، ولك حرية اختيار مكان صلاتك.'],
  ['هل يمكن تثبيت الموقع على الهاتف؟', 'نعم، راجع دليل التثبيت لأجهزة Android وiPhone.'],
  ['ماذا أفعل إذا نسيت كلمة المرور؟', 'استعمل صفحة الاسترجاع أو تواصل مع إدارة إقامتك للحصول على رمز مؤقت.'],
] as const

function PreviewCard() {
  return <div className="hero-art">
    <div className="hero-arch" aria-hidden="true" />
    <div className="hero-example">
      <div className="example-caption"><img src="/icons/logo.svg" width="31" height="31" alt="" /> مصلى الإقامة <small>مثال توضيحي</small></div>
      <div className="example-prayer"><div><span>الصلاة القادمة</span><strong>صلاة العصر</strong></div><b dir="ltr">15:30</b></div>
      <div className="example-counts"><span><b>12</b> ينوون الحضور</span><span><b>4</b> في الطريق</span><span><b>6</b> في المصلى</span></div>
      <div className="example-button"><UsersRound size={19} /> سأحضر إن شاء الله</div>
    </div>
  </div>
}
export function Landing() {
  return <main id="main">
    <section className="wrap hero">
      <div className="hero-copy"><p className="hero-kicker"><MapPin size={18} /> مصلى الإقامة الجامعية</p>
        <h1>لنُقم الصلاة <em>معًا</em></h1>
        <p>لا تذهب إلى مصلى الإقامة وأنت لا تعلم إن كانت هناك جماعة. نسّق مع زملائك، تعرّف على مواعيد إقامة الصلاة، واعرف حالة المصلى مباشرة.</p>
        <div className="actions"><Link to="/register" className={buttonClass()}>انضم الآن <ArrowLeft size={20} /></Link>
          <Link to="/login" className={buttonClass('outline')}>تسجيل الدخول</Link></div>
      </div>
      <PreviewCard />
    </section>
    <section className="problem-band"><div className="wrap problem"><div><h2>هل سبق أن ذهبت إلى المصلى ووجدته فارغًا؟</h2>
      <p>قد يصل كل طالب في وقت مختلف، خاصة عندما لا يكون موعد إقامة الصلاة واضحًا. مع جماعة تستطيع معرفة الموعد والتنسيق مع زملائك قبل الذهاب.</p></div>
      <div className="problem-points"><span><Clock3 /> موعد الجماعة واضح</span><span><UsersRound /> حالة المصلى تُحدّث لحظيًا</span>
        <span><BellRing /> إشعارات اختيارية</span><span><ShieldCheck /> حضور اختياري وخصوصية محفوظة</span></div>
    </div></section>
    <section className="wrap section" id="how"><h2 className="landing-title">كيف يعمل جماعة؟</h2>
      <div className="steps">{steps.map(([Icon, title, detail]) => <article key={title}><div className="step-icon"><Icon size={26} /></div>
        <h3>{title}</h3><p>{detail}</p></article>)}</div></section>
    <section className="wrap section faq"><h2 className="landing-title">الأسئلة الشائعة</h2>
      {questions.map(([q, a]) => <details key={q}><summary>{q}<ChevronDown size={20} /></summary><p>{a}</p></details>)}</section>
  </main>
}
const guide = [
  ['ما هو جماعة؟', 'خدمة لمشاركة مواقيت الجماعة في مصلى الإقامة والتنسيق مع زملائك. المشاركة اختيارية.'],
  ['كيف أنشئ حسابًا؟', 'اطلب رمز الانضمام من إدارة الإقامة، ثم سجل باسمك واختر اسم مستخدم وكلمة مرور.'],
  ['كيف أعرف موعد الصلاة؟', 'افتح المواقيت لعرض البرنامج الأسبوعي. موعد الإقامة هو الموعد الرئيسي. يظهر وقت الأذان عند إضافته.'],
  ['كيف أؤكد حضوري؟', 'اختر الصلاة واضغط «سأحضر إن شاء الله». يفتح التأكيد قبل موعد الإقامة بـ48 ساعة إذا بقي مفتوحًا.'],
  ['ماذا يعني أنا في الطريق؟', 'يظهر عدد من أبلغوا أنهم في الطريق. قد تبدأ الجماعة في موعدها المحدد.'],
  ['كيف أؤكد وصولي؟', 'اختر «أنا في المصلى» عند الوصول. يمكنك التأكيد حتى لو حضرت مباشرةً. اضغط «غادرت المصلى» عند مغادرتك.'],
  ['هل يمكنني إلغاء حضوري؟', 'اضغط «إلغاء تأكيد الحضور» من تفاصيل الصلاة قبل البدء.'],
  ['ماذا يحدث إذا ألغيت الجماعة؟', 'ستظهر حالة الإلغاء وسببه إن أضافته الإدارة. يتلقى من أكدوا الحضور إشعارًا حسب تفضيلاتهم.'],
  ['كيف أثبت الموقع على هاتفي؟', 'على Android اختر إضافة إلى الشاشة الرئيسية أو تثبيت التطبيق من قائمة المتصفح. على iPhone افتح الموقع في Safari ثم اختر مشاركة ← إضافة إلى الشاشة الرئيسية.'],
  ['كيف أسترجع حسابي؟', 'افتح «نسيت كلمة المرور». يمكنك الاسترجاع عبر بريد تحقق منه الحساب، أو طلب رمز قصير الصلاحية من الإدارة بعد التحقق من هويتك.'],
  ['هل معلوماتي خاصة؟', 'يرى زملاؤك الأعداد المجمعة فقط. راجع سياسة الخصوصية لمعرفة تفاصيل الاحتفاظ والحذف.'],
]
export function Help({ inApp = false }: { inApp?: boolean }) {
  const Area = inApp ? 'section' : 'main'
  return <Area className={inApp ? 'stack narrow' : 'wrap section narrow'}><Heading title="دليل استخدام جماعة" />
    <div className="faq">{guide.map(([q,a]) => <details key={q}><summary>{q}<ChevronDown size={20} /></summary><p>{a}</p></details>)}</div>
    <Link to="/app/report" className={buttonClass('outline')}>تواصل مع إدارة الإقامة</Link></Area>
}
export function Privacy() {
  return <main className="wrap section narrow prose"><Heading title="سياسة الخصوصية" />
    <h2>البيانات والغرض من استخدامها</h2><p>نحفظ الاسم واسم المستخدم وعضوية الإقامة لتشغيل الحساب والتحقق من الصلاحيات، وبريد الاسترجاع إذا أضفته وأكدته. تعالج Supabase كلمة المرور وتدير الجلسات. تُسجّل حالة الحضور التي تختارها لتنسيق الجماعة. لا نطلب الموقع الجغرافي.</p>
    <h2>من يستطيع الوصول؟</h2><p>ترى بيانات حسابك وحالة حضورك. يرى زملاؤك في الإقامة الأعداد الإجمالية. ترى الإدارة معلومات العضوية والبلاغات اللازمة للإدارة. تُقيد البيانات بحسب الإقامة والصلاحية.</p>
    <h2>مدة الاحتفاظ</h2><p>تحذف سجلات حالة الحضور المستخدمة في التنسيق تلقائيًا خلال 24 ساعة من إغلاق الجلسة أو خلال مدة أقصر تحددها الإقامة. تُحفظ بعض الأعداد المجمعة لتحسين التنسيق. يحذف مركز الإشعارات رسائله بعد 30 يومًا.</p>
    <p>يُحفظ لك سجل شخصي بالصلوات التي أكدت فيها وجودك في المصلى (نوع الصلاة وتاريخها فقط). لا يراه غيرك ولا تراه الإدارة، ويُحذف تلقائيًا بعد سنة، ويمكنك مسحه في أي وقت من صفحة «سجلي».</p>
    <h2>طلب حذف الحساب</h2><p>أرسل الطلب من صفحة «حسابي». يمكن لإدارة الإقامة متابعة الطلب والتحقق من هويتك قبل استكمال الحذف.</p>
    <Link to="/app/profile" className={buttonClass('outline')}>الذهاب إلى حسابي</Link>
  </main>
}
export function NotFound() {
  return <main className="wrap section narrow"><Heading title="الصفحة غير موجودة" sub="تحقق من الرابط أو عد إلى الصفحة الرئيسية." />
    <Link to="/" className={buttonClass()}>العودة للرئيسية</Link></main>
}
