import { useState, type ReactNode } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { z } from 'zod'
import { useSession } from '../app/session'
import { invokeAuth, supabase } from '../lib/backend'
import { Button, Feedback, Heading } from '../components/ui'

const username = z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9_]{2,23}$/, 'استخدم 3 إلى 24 حرفًا إنجليزيًا أو رقمًا أو شرطة سفلية، وابدأ بحرف.')
const password = z.string().min(8, 'اكتب 8 أحرف على الأقل.').refine(v => new TextEncoder().encode(v).length <= 72, 'كلمة المرور طويلة جدًا.')
const loginSchema = z.object({ username, password })
const registerSchema = loginSchema.extend({
  name: z.string().trim().min(2, 'اكتب الاسم واللقب.').max(100),
  confirm: z.string(), code: z.string().trim().toUpperCase().regex(/^([0-9A-F]{24})?$/, 'تحقق من رمز الانضمام.'),
  email: z.union([z.literal(''), z.email('أدخل بريدًا صحيحًا.')]), accepted: z.boolean(),
}).refine(v => v.confirm === v.password, { path: ['confirm'], message: 'كلمتا المرور غير متطابقتين.' })
  .refine(v => v.accepted, { path: ['accepted'], message: 'وافق على سياسة الخصوصية للمتابعة.' })
const forgotSchema = z.object({ username })
const newPassword = z.object({ password, confirm: z.string() })
  .refine(v => v.password === v.confirm, { path: ['confirm'], message: 'كلمتا المرور غير متطابقتين.' })

function AuthCard({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return <main className="auth-stage wrap"><div className="surface auth-card"><Heading title={title} sub={sub} />
    {!supabase && <p className="feedback fail">يلزم إعداد الاتصال بخادم المنصة لتفعيل الحسابات.</p>}
    {children}</div></main>
}
export function Field({ label, error, children }: { label: ReactNode; error?: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}{error && <small role="alert" className="field-error">{error}</small>}</label>
}
export function PasswordField({ label, error, children }: { label: string; error?: string; children: (visible: boolean) => ReactNode }) {
  const [visible, show] = useState(false)
  return <div className="password-wrap"><Field label={label} error={error}>{children(visible)}</Field>
    <button type="button" className="icon-button password-toggle" aria-label={visible ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
      onClick={() => show(v => !v)}>{visible ? <EyeOff size={20} /> : <Eye size={20} />}</button></div>
}
export function Login() {
  const session = useSession()
  const location = useLocation()
  const next = typeof location.state?.next === 'string' && /^\/(?:app|admin|moderator)(?:[/?]|$)/.test(location.state.next) ? location.state.next : '/app'
  const [error, setError] = useState<unknown>()
  const form = useForm({ resolver: zodResolver(loginSchema), defaultValues: { username: '', password: '' } })
  if (session) return <Navigate replace to={next} />
  return <AuthCard title="تسجيل الدخول" sub="ادخل إلى برنامج مصلى إقامتك.">
    <form onSubmit={form.handleSubmit(async values => {
      setError(undefined)
      try { await invokeAuth({ action: 'login', ...values }) } catch (e) { setError(e) }
    })}>
      <Field label="اسم المستخدم" error={form.formState.errors.username?.message}><input dir="ltr" autoComplete="username" {...form.register('username')} /></Field>
      <PasswordField label="كلمة المرور" error={form.formState.errors.password?.message}>{visible =>
        <input type={visible ? 'text' : 'password'} dir="ltr" autoComplete="current-password" {...form.register('password')} />}</PasswordField>
      <Feedback error={error} /><Button type="submit" disabled={!supabase || form.formState.isSubmitting}>تسجيل الدخول</Button>
    </form>
    <div className="auth-links"><Link to="/forgot-password">نسيت كلمة المرور؟</Link><Link to="/register">إنشاء حساب جديد</Link></div>
  </AuthCard>
}
export function Register() {
  const session = useSession()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [error, setError] = useState<unknown>()
  const [created, setCreated] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const form = useForm({ resolver: zodResolver(registerSchema),
    defaultValues: { name: '', username: '', password: '', confirm: '', code: '', email: '', accepted: false } })
  const strength = form.watch('password')
  if (session && !submitting && !error) return <Navigate replace to="/app" />
  return <AuthCard title="إنشاء حساب" sub="انضم إلى زملائك في الإقامة.">
    <form onSubmit={form.handleSubmit(async values => {
      setError(undefined)
      setSubmitting(true)
      try {
        const result = await invokeAuth({ action: 'register', username: values.username, name: values.name,
          password: values.password, accepted: values.accepted, code: values.code, slug: params.get('residence') || '' })
        setCreated(true)
        if (result.created) { navigate('/login', { replace: true }); return }
        if (values.email) {
          const { error: emailError } = await supabase!.auth.updateUser({ email: values.email },
            { emailRedirectTo: new URL('/app/profile', location.origin).href })
          if (emailError) throw emailError
          navigate('/app/profile', { state: { emailSent: true } })
        }
      } catch (e) { setError(e) } finally { setSubmitting(false) }
    })}>
      <Field label="الاسم واللقب" error={form.formState.errors.name?.message}><input maxLength={100} autoComplete="name" {...form.register('name')} /></Field>
      <Field label="اسم المستخدم" error={form.formState.errors.username?.message}><input dir="ltr" autoComplete="username" {...form.register('username')} /></Field>
      <PasswordField label="كلمة المرور" error={form.formState.errors.password?.message}>{visible =>
        <input type={visible ? 'text' : 'password'} dir="ltr" autoComplete="new-password" {...form.register('password')} />}</PasswordField>
      {strength && <div className="strength"><meter min={0} max={3} value={Number(strength.length >= 8) + Number(strength.length >= 12) + Number(/[^a-z]/i.test(strength))}
        aria-label="قوة كلمة المرور" /><small>قوة كلمة المرور</small></div>}
      <Field label="تأكيد كلمة المرور" error={form.formState.errors.confirm?.message}><input type="password" dir="ltr" autoComplete="new-password" {...form.register('confirm')} /></Field>
      <Field label="رمز الانضمام إلى الإقامة" error={form.formState.errors.code?.message}><input dir="ltr" autoComplete="off" maxLength={26} {...form.register('code')} /></Field>
      <Field label="بريد الاسترجاع (اختياري)" error={form.formState.errors.email?.message}><input type="email" dir="ltr" autoComplete="email" {...form.register('email')} /></Field>
      <label className="check"><input type="checkbox" {...form.register('accepted')} /><span>أوافق على <Link to="/privacy" target="_blank" rel="noreferrer">سياسة الخصوصية</Link></span></label>
      {form.formState.errors.accepted && <p className="field-error" role="alert">{form.formState.errors.accepted.message}</p>}
      <Feedback error={error} />
      {created ? <Link to="/app/profile" className="btn btn-solid">متابعة إلى حسابي</Link> :
        <Button type="submit" disabled={!supabase || submitting}>إنشاء حساب</Button>}
    </form>
    <div className="auth-links"><Link to="/login">لديك حساب؟ تسجيل الدخول</Link></div>
  </AuthCard>
}
export function ForgotPassword() {
  const form = useForm({ resolver: zodResolver(forgotSchema), defaultValues: { username: '' } })
  const [error, setError] = useState<unknown>()
  const [sent, setSent] = useState(false)
  return <AuthCard title="استرجاع الحساب" sub="يلزم بريد استرجاع تم تأكيده مسبقًا.">
    <form onSubmit={form.handleSubmit(async input => {
      setError(undefined); setSent(false)
      try { await invokeAuth({ action: 'request-reset', ...input }); setSent(true) } catch (e) { setError(e) }
    })}>
      <Field label="اسم المستخدم" error={form.formState.errors.username?.message}><input dir="ltr" autoComplete="username" {...form.register('username')} /></Field>
      <Button type="submit" disabled={!supabase || form.formState.isSubmitting}>طلب رابط الاسترجاع</Button>
      <Feedback error={error} success={sent ? 'إذا كان للحساب بريد استرجاع مؤكد، سيصل إليه رابط الاسترجاع.' : undefined} />
    </form>
    <p>إذا لم تضف بريدًا، تواصل مع إدارة الإقامة للتحقق من هويتك وإصدار رمز مؤقت.</p>
    <div className="auth-links"><Link to="/reset-password?assisted=1">لدي رمز استرجاع</Link><Link to="/login">العودة إلى تسجيل الدخول</Link></div>
  </AuthCard>
}
export function ResetPassword() {
  const [params] = useSearchParams()
  const assisted = params.has('assisted')
  const session = useSession()
  const [token, setToken] = useState('')
  const [error, setError] = useState<unknown>()
  const [changed, setChanged] = useState(false)
  const form = useForm({ resolver: zodResolver(newPassword), defaultValues: { password: '', confirm: '' } })
  return <AuthCard title="تعيين كلمة مرور جديدة">
    {!assisted && !session && !changed && <p>افتح رابط الاسترجاع الذي وصلك إلى البريد.</p>}
    {(assisted || session) && !changed && <form onSubmit={form.handleSubmit(async values => {
      setError(undefined)
      try {
        if (assisted) await invokeAuth({ action: 'assisted-reset', token, password: values.password })
        else {
          const { error } = await supabase!.auth.updateUser({ password: values.password })
          if (error) throw error
          await supabase!.auth.signOut({ scope: 'global' })
        }
        setChanged(true)
      } catch (e) { setError(e) }
    })}>
      {assisted && <Field label="رمز الاسترجاع"><input dir="ltr" value={token} onChange={e => setToken(e.target.value)} required minLength={48} maxLength={48} /></Field>}
      <PasswordField label="كلمة المرور الجديدة" error={form.formState.errors.password?.message}>{visible =>
        <input type={visible ? 'text' : 'password'} autoComplete="new-password" {...form.register('password')} />}</PasswordField>
      <Field label="تأكيد كلمة المرور" error={form.formState.errors.confirm?.message}><input type="password" autoComplete="new-password" {...form.register('confirm')} /></Field>
      <Button type="submit" disabled={!supabase || form.formState.isSubmitting}>حفظ كلمة المرور</Button>
    </form>}
    <Feedback error={error} success={changed ? 'تم تغيير كلمة المرور.' : undefined} />
    <div className="auth-links"><Link to="/login">العودة إلى تسجيل الدخول</Link></div>
  </AuthCard>
}
