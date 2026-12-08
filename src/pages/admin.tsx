import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAction, useOnline, useResidenceQuery } from '../app/coordination'
import { useMembership } from '../app/session'
import { Button, Dialog, Empty, Failure, Feedback, Heading, Loading, buttonClass } from '../components/ui'
import { roles, type Announcement, type Lesson, type Role, type ResidenceConfig } from '../lib/backend'
import { dailyPrayers } from '../lib/adhan'
import { allPrayers, dateKey, dateLabel, dateTimeInput, firstOfWeek, localDateTime, moveDay, prayerNames, timeLabel } from '../lib/prayers'
import { Field } from './auth'
import { LivePanel } from './staff'

type Overview = { accounts: number; active: number; reports: number; published: number; cancelled: number }
const overviewLabels: Record<keyof Overview, string> = { accounts: 'الحسابات المسجلة', active: 'الحسابات النشطة',
  reports: 'البلاغات المفتوحة', published: 'الصلوات المنشورة للأيام السبعة القادمة', cancelled: 'الجماعات الملغاة للأيام السبعة القادمة' }
function Stats({ stats }: { stats: [string, number | string | null][] }) {
  return <div className="stats-grid">{stats.map(([label, value]) => <div className="surface stat" key={label}>
    <strong>{value === null ? '—' : value}</strong><span>{label}</span></div>)}</div>
}
export function AdminHome() {
  const query = useResidenceQuery<Overview>('jamaa_overview')
  const log = useResidenceQuery<Audit[]>('jamaa_audit')
  return <div className="stack"><Heading title="لوحة إدارة المصلى" sub="البرنامج والجماعة المباشرة وحسابات الإقامة." />
    {query.isPending && <Loading />}{query.isError && <Failure error={query.error} retry={() => void query.refetch()} />}
    {query.data && <Stats stats={Object.entries(overviewLabels).map(([key, label]) => [label, query.data![key as keyof Overview]])} />}
    <div className="actions">{[['/admin/schedule', 'إضافة برنامج أسبوعي'], ['/admin/prayers', 'تعديل الموعد أو الإلغاء'],
      ['/admin/live', 'حالة المصلى'], ['/admin/announcements', 'إضافة إعلان'], ['/admin/moderators', 'إدارة المشرفين'],
      ['/admin/qr', 'إنشاء رمز انضمام']].map(([path, label]) => <Link key={path} to={path} className={buttonClass('outline')}>{label}</Link>)}</div>
    <LivePanel admin overview />
    <h2>آخر الإجراءات الإدارية</h2>
    {log.data && <AuditList items={log.data.slice(0, 4)} />}
    {log.isError && <Failure error={log.error} retry={() => void log.refetch()} />}
  </div>
}
type Member = { id: string; username: string; full_name: string; role: Role; suspended: boolean; created_at: string }
export function UsersPage({ moderators = false }: { moderators?: boolean }) {
  const { name } = useMembership()
  const [search, setSearch] = useState('')
  const [role, setRole] = useState('')
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState<{ member: Member; action: string; label: string }>()
  const [token, setToken] = useState('')
  const query = useResidenceQuery<Member[]>('jamaa_users', { search, filter_role: moderators ? 'moderator' : role, filter_status: status, page })
  const modify = useAction('jamaa_member_control')
  const recovery = useAction<string>('jamaa_issue_recovery')
  return <div className="stack"><Heading title={moderators ? 'إدارة المشرفين' : 'حسابات الإقامة'} sub={name}
    action={moderators ? <Link to="/admin/users" className={buttonClass('outline')}>تعيين مشرف من الحسابات</Link> : undefined} />
    <div className="surface form-card"><div className="actions">
      <Field label="ابحث بالاسم أو اسم المستخدم"><input type="search" value={search} maxLength={100}
        onChange={e => { setPage(0); setSearch(e.target.value) }} /></Field>
      {!moderators && <Field label="الدور"><select value={role} onChange={e => { setPage(0); setRole(e.target.value) }}>
        <option value="">الكل</option>{Object.entries(roles).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></Field>}
      <Field label="حالة العضوية"><select value={status} onChange={e => { setPage(0); setStatus(e.target.value) }}>
        <option value="">الكل</option><option value="active">نشط</option><option value="suspended">موقوف</option></select></Field></div></div>
    {query.isPending && <Loading />}{query.isError && <Failure error={query.error} retry={() => void query.refetch()} />}
    {query.data?.length === 0 && <Empty>لا توجد حسابات مطابقة.</Empty>}
    <Feedback error={modify.error || recovery.error} success={modify.isSuccess ? 'تم تحديث العضوية.' : undefined} />
    {query.data?.map(m => <article key={m.id} className="surface form-card">
      <div className="prayer-head"><div><h2>{m.full_name}</h2><p><b dir="ltr">{m.username}</b> · {roles[m.role]} · {dateLabel(m.created_at)}</p></div>
        <span className="status">{m.suspended ? 'موقوف' : 'نشط'}</span></div>
      {m.role !== 'admin' && <div className="actions">{[
        m.role === 'moderator' ? ['demote', 'إلغاء دور المشرف'] : ['promote', 'تعيين مشرف'],
        m.suspended ? ['reactivate', 'إعادة التفعيل'] : ['suspend', 'إيقاف الحساب'],
        ...(m.suspended ? [] : [['recover', 'إصدار رمز استرجاع']]),
      ].map(([action, label]) => <Button key={action} variant={action === 'suspend' ? 'danger' : 'outline'}
        onClick={() => { modify.reset(); recovery.reset(); setSelected({ member: m, action, label }) }}>{label}</Button>)}</div>}
    </article>)}
    <div className="actions"><Button variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>السابقة</Button>
      <span>الصفحة {page + 1}</span><Button variant="outline" disabled={query.data?.length !== 20} onClick={() => setPage(page + 1)}>التالية</Button></div>
    <Dialog title={selected?.label || 'رمز استرجاع'} description={selected?.action === 'recover' ?
      'تحقق من هوية الطالب قبل الإصدار، ثم سلّمه الرمز عبر قناة خاصة. الرمز صالح لمدة 20 دقيقة ويستخدم مرة واحدة.' :
      selected ? 'الحساب المعني · ' + selected.member.full_name : 'سلّم الرمز للطالب بعد التحقق من الهوية.'}
      open={!!selected || !!token} onOpenChange={v => { if (!v) { setSelected(undefined); setToken(''); recovery.reset() } }}>
      {token ? <input readOnly aria-label="رمز الاسترجاع" dir="ltr" value={token} onFocus={e => e.target.select()} /> :
        <Button disabled={!selected || recovery.isPending || modify.isPending} onClick={() => {
          if (!selected) return
          const student = selected.member.id
          if (selected.action === 'recover') recovery.mutate({ student }, { onSuccess: result => { setToken(result); setSelected(undefined) } })
          else modify.mutate({ student, action: selected.action }, { onSettled: () => setSelected(undefined) })
        }}>تأكيد الإجراء</Button>}
      <Feedback error={recovery.error} /></Dialog>
  </div>
}
const categories: Record<string, string> = { general: 'إعلان عام', schedule: 'تغيير في البرنامج', alert: 'تنبيه', activity: 'درس أو نشاط', maintenance: 'صيانة المصلى' }
const publishStates: Record<string, string> = { draft: 'مسودة', published: 'منشور', archived: 'مؤرشف' }
function AnnouncementForm({ initial, done }: { initial?: Announcement; done: (saved?: boolean) => void }) {
  const write = useAction('jamaa_announcement_save')
  return <form className="surface form-card" onSubmit={e => {
    e.preventDefault()
    const fields = new FormData(e.currentTarget)
    write.mutate({ entry: initial?.id ?? null, data: {
      title: fields.get('title'), content: fields.get('content'), category: fields.get('category'), status: fields.get('status'),
      pinned: fields.has('pinned'), urgent: fields.has('urgent'), notify: fields.has('notify'),
      starts_at: localDateTime(String(fields.get('start') || '')), ends_at: localDateTime(String(fields.get('end') || '')),
    } }, { onSuccess: () => done(true) })
  }}>
    <h2>{initial ? 'تعديل إعلان' : 'إعلان جديد'}</h2>
    <Field label="العنوان"><input name="title" required minLength={2} maxLength={100} defaultValue={initial?.title} /></Field>
    <Field label="نص الإعلان"><textarea name="content" minLength={2} maxLength={3000} required defaultValue={initial?.content} /></Field>
    <div className="two-columns"><Field label="الفئة"><select name="category" defaultValue={initial?.category ?? 'general'}>
      {Object.entries(categories).map(([key,value]) => <option key={key} value={key}>{value}</option>)}</select></Field>
      <Field label="الحالة"><select name="status" defaultValue={initial?.status ?? 'draft'}>
        {Object.entries(publishStates).map(([key,value]) => <option key={key} value={key}>{value}</option>)}</select></Field></div>
    <div className="two-columns"><Field label="بداية العرض (بتوقيت الجزائر)">
      <input type="datetime-local" name="start" defaultValue={initial ? dateTimeInput(initial.starts_at) : undefined} /></Field>
      <Field label="نهاية العرض (اختياري)"><input type="datetime-local" name="end" defaultValue={initial?.ends_at ? dateTimeInput(initial.ends_at) : undefined} /></Field></div>
    <div className="actions">
      <label className="check"><input type="checkbox" name="pinned" defaultChecked={initial?.pinned} /> تثبيت</label>
      <label className="check"><input type="checkbox" name="urgent" defaultChecked={initial?.urgent} /> أولوية عاجلة</label>
      <label className="check"><input type="checkbox" name="notify" defaultChecked={initial?.notify} /> إرسال إشعار</label></div>
    <div className="actions"><Button type="submit" disabled={write.isPending}>حفظ الإعلان</Button><Button variant="outline" onClick={() => done()}>رجوع</Button></div>
    <Feedback error={write.error} />
  </form>
}
export function AnnouncementsAdmin() {
  const [editing, edit] = useState<Announcement | 'new'>()
  const [saved, setSaved] = useState(false)
  const query = useResidenceQuery<Announcement[]>('jamaa_announcements', { manage: true })
  return <div className="stack"><Heading title="إدارة الإعلانات" action={<Button onClick={() => { edit('new'); setSaved(false) }}>إعلان جديد</Button>} />
    {editing && <AnnouncementForm key={editing === 'new' ? 'new' : editing.id} initial={editing === 'new' ? undefined : editing}
      done={success => { edit(undefined); setSaved(!!success) }} />}
    <Feedback success={saved ? 'تم حفظ الإعلان.' : undefined} />
    {query.isPending && <Loading />}{query.isError && <Failure error={query.error} retry={() => void query.refetch()} />}
    {query.data?.length === 0 && <Empty>لا توجد إعلانات محفوظة.</Empty>}
    {query.data?.map(a => <article className="surface form-card" key={a.id}><div className="prayer-head"><div><h2>{a.title}</h2>
      <p>{categories[a.category]} · {dateLabel(a.starts_at)}</p></div><span className="status">{publishStates[a.status]}</span></div>
      <p className="preserve-space">{a.content}</p><Button variant="outline" onClick={() => { edit(a); setSaved(false) }}>تعديل</Button></article>)}
  </div>
}
function LessonForm({ initial, done }: { initial?: Lesson; done: (saved?: boolean) => void }) {
  const save = useAction<string>('jamaa_lesson_save')
  const online = useOnline()
  return <form className="surface form-card" onSubmit={e => {
    e.preventDefault()
    const fields = new FormData(e.currentTarget)
    save.mutate({ entry: initial?.id ?? null, data: {
      title: fields.get('title'), teacher: fields.get('teacher'), description: fields.get('description'),
      after_prayer: fields.get('after_prayer'), starts_at: localDateTime(String(fields.get('starts_at') || '')),
      notify: fields.has('notify'),
    } }, { onSuccess: () => done(true) })
  }}>
    <h2>{initial ? 'تعديل الحلقة' : 'حلقة جديدة'}</h2>
    <Field label="العنوان"><input name="title" required minLength={2} maxLength={100} defaultValue={initial?.title} /></Field>
    <Field label="المدرّس (اختياري)"><input name="teacher" maxLength={100} defaultValue={initial?.teacher ?? ''} /></Field>
    <Field label="الوصف (اختياري)"><textarea name="description" maxLength={1000} defaultValue={initial?.description ?? ''} /></Field>
    <div className="two-columns">
      <Field label="بعد صلاة (اختياري)"><select name="after_prayer" defaultValue={initial?.after_prayer ?? ''}>
        <option value="">—</option>{allPrayers.map(p => <option key={p} value={p}>{prayerNames[p]}</option>)}
      </select></Field>
      <Field label="الموعد (بتوقيت الجزائر)"><input name="starts_at" type="datetime-local" required
        defaultValue={initial ? dateTimeInput(initial.starts_at) : undefined} /></Field>
    </div>
    {!initial && <label className="check"><input name="notify" type="checkbox" /> إرسال إشعار للطلبة</label>}
    <div className="actions"><Button type="submit" disabled={!online || save.isPending}>حفظ الحلقة</Button>
      <Button variant="outline" disabled={save.isPending} onClick={() => done()}>رجوع</Button></div>
    <Feedback error={save.error} />
  </form>
}
export function LessonsAdmin() {
  const [editing, edit] = useState<Lesson | 'new'>()
  const [target, setTarget] = useState<Lesson>()
  const [saved, setSaved] = useState(false)
  const query = useResidenceQuery<Lesson[]>('jamaa_lessons', { manage: true })
  const cancel = useAction('jamaa_lesson_cancel')
  const online = useOnline()
  return <div className="stack"><Heading title="إدارة الحلقات والدروس"
    action={<Button disabled={!!editing || !!target} onClick={() => { edit('new'); setSaved(false); cancel.reset() }}>حلقة جديدة</Button>} />
    {editing && <LessonForm key={editing === 'new' ? 'new' : editing.id} initial={editing === 'new' ? undefined : editing}
      done={success => { edit(undefined); setSaved(!!success) }} />}
    <Feedback success={saved ? 'تم حفظ الحلقة.' : cancel.isSuccess ? 'تم إلغاء الحلقة.' : undefined} />
    {query.isPending && <Loading />}
    {query.isError && <Failure error={query.error} retry={() => void query.refetch()} />}
    {query.data?.length === 0 && <Empty>لا توجد حلقات محفوظة.</Empty>}
    {query.data?.map(lesson => <article key={lesson.id} className="surface form-card">
      <div className="prayer-head"><div><h2>{lesson.title}</h2>
        <p>{dateLabel(lesson.starts_at)} · {timeLabel(lesson.starts_at)} · {lesson.count} ينوون الحضور</p></div>
        {lesson.cancelled && <span className="status state-cancelled">ملغاة</span>}</div>
      {!lesson.cancelled && <div className="actions">
        <Button variant="outline" disabled={!!editing} onClick={() => { edit(lesson); setSaved(false); cancel.reset() }}>تعديل</Button>
        <Button variant="danger" disabled={!online || !!editing || cancel.isPending}
          onClick={() => { setTarget(lesson); setSaved(false); cancel.reset() }}>إلغاء الحلقة</Button>
      </div>}
    </article>)}
    <Dialog open={!!target} onOpenChange={open => { if (!open && !cancel.isPending) setTarget(undefined) }}
      title="هل تريد إلغاء الحلقة؟" description={target?.title ?? ''}>
      <div className="actions">
        <Button variant="danger" disabled={!online || cancel.isPending || !target} onClick={() => {
          if (target) cancel.mutate({ l: target.id }, { onSuccess: () => setTarget(undefined) })
        }}>تأكيد الإلغاء</Button>
        <Button variant="outline" disabled={cancel.isPending} onClick={() => setTarget(undefined)}>رجوع</Button>
      </div>
      <Feedback error={cancel.error} />
    </Dialog>
  </div>
}
const numberFields: [keyof ResidenceConfig, string, number, number][] = [
  ['way_before', 'فتح حالة في الطريق (دقيقة قبل الموعد)', 1, 120],
  ['arrival_before', 'فتح تأكيد الوصول (دقيقة قبل الموعد)', 1, 180],
  ['way_timeout', 'انتهاء حالة في الطريق (دقيقة)', 1, 180],
  ['presence_timeout', 'انتهاء تأكيد الوصول (دقيقة)', 1, 240],
  ['grace', 'مهلة التنسيق بعد الموعد (دقيقة)', 5, 180],
  ['retention', 'الاحتفاظ بسجل الحضور (ساعة كحد أقصى)', 1, 24],
  ['gathering_threshold', 'الحد الأدنى لإشعار التجمع', 1, 20],
]
function ResidenceForm({ config }: { config: ResidenceConfig }) {
  const save = useAction('jamaa_residence_settings')
  return <form className="surface form-card" onSubmit={e => {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    save.mutate({ data: { ...Object.fromEntries(data.entries()), registration: data.has('registration'),
      invitation_required: data.has('invitation_required'), display_enabled: data.has('display_enabled'),
      iqama_offsets: Object.fromEntries(dailyPrayers.map(p => [p, Number(data.get('iqama_' + p))])),
      adhan_adjust: Object.fromEntries(dailyPrayers.map(p => [p, Number(data.get('adjust_' + p))])),
    } })
  }}>
    <div className="two-columns"><Field label="اسم الإقامة"><input name="name" required minLength={2} maxLength={120} defaultValue={config.name} /></Field>
      <Field label="اسم المصلى"><input name="room" required minLength={2} maxLength={120} defaultValue={config.room} /></Field>
      <Field label="التوقيت"><input value={config.timezone} readOnly dir="ltr" /></Field>
      <Field label="نافذة تأكيد الحضور"><input value="48 ساعة" readOnly /></Field></div>
    <div className="two-columns">{numberFields.map(([k,label,min,max]) => <Field label={label} key={k}>
      <input name={k} type="number" required min={min} max={max} defaultValue={Number(config[k])} /></Field>)}</div>
    <label className="check"><input type="checkbox" name="registration" defaultChecked={config.registration} /> السماح بالتسجيل</label>
    <label className="check"><input type="checkbox" name="invitation_required" defaultChecked={config.invitation_required} /> طلب رمز الانضمام</label>
    <label className="check"><input type="checkbox" name="display_enabled" defaultChecked={config.display_enabled} /> تفعيل شاشة المصلى العامة</label>
    <h2>حساب المواقيت</h2>
    <div className="two-columns">
      <Field label="خط العرض"><input name="latitude" type="number" min={-90} max={90} step="0.00001" defaultValue={config.latitude ?? ''} /></Field>
      <Field label="خط الطول"><input name="longitude" type="number" min={-180} max={180} step="0.00001" defaultValue={config.longitude ?? ''} /></Field>
    </div>
    <p className="subtle">يمكن نسخ الإحداثيات من خرائط Google بالنقر المطوّل على موقع المصلى.</p>
    <div className="table-scroll" tabIndex={0} aria-label="فوارق الأذان والإقامة"><table>
      <thead><tr><th scope="col">الصلاة</th><th scope="col">الإقامة بعد الأذان (دقيقة)</th><th scope="col">تعديل الأذان (دقيقة ±)</th></tr></thead>
      <tbody>{dailyPrayers.map(p => <tr key={p}><th scope="row">{prayerNames[p]}</th>
        <td><input name={'iqama_' + p} aria-label={'فارق الإقامة لصلاة ' + prayerNames[p]} type="number" required min={0} max={90} defaultValue={config.iqama_offsets[p]} /></td>
        <td><input name={'adjust_' + p} aria-label={'تعديل أذان صلاة ' + prayerNames[p]} type="number" required min={-30} max={30} defaultValue={config.adhan_adjust[p]} /></td>
      </tr>)}</tbody>
    </table></div>
    <Button type="submit" disabled={save.isPending}>حفظ الإعدادات</Button><Feedback error={save.error} success={save.isSuccess ? 'تم حفظ الإعدادات.' : undefined} />
  </form>
}
export function ResidenceSettings() {
  const query = useResidenceQuery<ResidenceConfig>('jamaa_residence_settings')
  return <div className="stack"><Heading title="إعدادات الإقامة والمصلى" />
    {query.isPending ? <Loading /> : query.isError ? <Failure error={query.error} retry={() => void query.refetch()} /> : <ResidenceForm config={query.data} />}
  </div>
}
type Report = { id: string; user_id: string | null; category: string; message: string; created_at: string; resolved_at: string | null }
export function ReportsAdmin() {
  const query = useResidenceQuery<Report[]>('jamaa_reports')
  const resolve = useAction('jamaa_reports')
  const categories: Record<string, string> = { problem: 'مشكلة', suggestion: 'اقتراح', deletion: 'طلب حذف الحساب' }
  return <div className="stack"><Heading title="بلاغات الإقامة" />
    {query.isPending && <Loading />}{query.isError && <Failure error={query.error} retry={() => void query.refetch()} />}
    {query.data?.length === 0 && <Empty>لا توجد بلاغات.</Empty>}
    <Feedback error={resolve.error} success={resolve.isSuccess ? 'تم إغلاق البلاغ.' : undefined} />
    {query.data?.map(r => <article className="surface form-card" key={r.id}><div className="prayer-head"><div><h2>{categories[r.category]}</h2>
      <small>{dateLabel(r.created_at)} · {timeLabel(r.created_at)}</small></div><span className="status">{r.resolved_at ? 'مغلق' : 'مفتوح'}</span></div>
      <p className="preserve-space">{r.message}</p>
      {r.category === 'deletion' && r.user_id && <p>معرّف الحساب <code dir="ltr">{r.user_id}</code></p>}
      {!r.resolved_at && <Button variant="outline" disabled={resolve.isPending}
        onClick={() => resolve.mutate({ resolved: r.id })}>تعليم كمعالج</Button>}</article>)}
  </div>
}
type Audit = { id: string; action: string; resource_id: string | null; details: { reason?: string }; created_at: string }
const auditLabels: Record<string, string> = { gather: 'وضع حالة التجمع', start: 'بدء الجماعة', complete: 'إنهاء الجماعة', correct: 'تصحيح الحالة',
  cancel: 'إلغاء الجماعة', restore: 'إعادة برمجة الجماعة', change: 'تعديل الموعد', close_booking: 'إغلاق التأكيد', open_booking: 'إعادة فتح التأكيد',
  week_published: 'نشر البرنامج', week_saved: 'حفظ مسودة', settings_updated: 'حفظ الإعدادات', report_resolved: 'إغلاق البلاغ',
  duty_assigned: 'تعيين الإمامة/الأذان', lesson_saved: 'حفظ حلقة', lesson_cancelled: 'إلغاء حلقة',
  announcement_saved: 'حفظ الإعلان', invite_created: 'إصدار دعوة', invite_revoked: 'إبطال دعوة', assisted_recovery: 'إصدار رمز استرجاع',
  promote: 'تعيين مشرف', demote: 'إلغاء صلاحية المشرف', suspend: 'إيقاف حساب', reactivate: 'إعادة تفعيل حساب',
  telegram_code: 'إنشاء رمز ربط تلغرام', telegram_linked: 'ربط حساب تلغرام' }
function AuditList({ items }: { items: Audit[] }) {
  return items.length ? <div className="surface day-list">{items.map(a => <div className="prayer-row" key={a.id}>
    <div><strong>{auditLabels[a.action] || 'إجراء إداري'}</strong>{a.details.reason && <p>{a.details.reason}</p>}</div>
    <small>{dateLabel(a.created_at)} · {timeLabel(a.created_at)}</small></div>)}</div> : <Empty>لا توجد إجراءات في هذه الفترة.</Empty>
}
export function AuditPage() {
  const [pages, setPages] = useState<string[]>([])
  const query = useResidenceQuery<Audit[]>('jamaa_audit', { before_id: pages.at(-1) || null })
  return <div className="stack"><Heading title="سجل الإدارة" sub="إجراءات إدارة المصلى والإقامة." />
    {query.isPending && <Loading />}{query.isError && <Failure error={query.error} retry={() => void query.refetch()} />}
    {query.data && <AuditList items={query.data} />}
    <div className="actions"><Button variant="outline" disabled={!pages.length} onClick={() => setPages(pages.slice(0,-1))}>الأحدث</Button>
      <Button variant="outline" disabled={query.data?.length !== 30} onClick={() => setPages([...pages, query.data!.at(-1)!.id])}>الأقدم</Button></div></div>
}
type Analytics = { scheduled: number; completed: number; cancelled: number; expired: number; unclosed: number; reported: number | null;
  new_accounts: number; participation: { day: string; reported: number }[] }
const analyticsLabels: Record<Exclude<keyof Analytics, 'participation'>, string> = { scheduled: 'الجماعات المبرمجة', completed: 'الجماعات المنتهية',
  cancelled: 'الجماعات الملغاة', expired: 'الجماعات غير المؤكدة', unclosed: 'جماعات دون تأكيد الانتهاء',
  reported: 'مجموع الوصول المصرح به للفئات المعروضة', new_accounts: 'حسابات جديدة' }
export function AnalyticsPage() {
  const today = dateKey()
  const week = firstOfWeek(today)
  const [from, setFrom] = useState(week)
  const [to, setTo] = useState(moveDay(week, 6))
  const query = useResidenceQuery<Analytics>('jamaa_analytics', { first_day: from, last_day: to })
  const participation = query.data?.participation ?? []
  const largest = Math.max(1, ...participation.map(d => d.reported))
  return <div className="stack"><Heading title="إحصاءات المصلى" sub="أعداد مجمعة من تأكيدات الطلاب. تُحجب أعداد الوصول للجماعات ذات العدد الأقل من ثلاثة." />
    <div className="surface form-card"><div className="actions">{[
      ['اليوم', today, today], ['هذا الأسبوع', week, moveDay(week,6)], ['الأسبوع السابق', moveDay(week,-7), moveDay(week,-1)],
    ].map(([label,start,end]) => <Button key={label} variant="outline" onClick={() => { setFrom(start); setTo(end) }}>{label}</Button>)}</div>
    <div className="two-columns"><Field label="من تاريخ"><input type="date" value={from} onChange={e => { if (e.target.value) setFrom(e.target.value) }} /></Field>
      <Field label="إلى تاريخ"><input type="date" value={to} onChange={e => { if (e.target.value) setTo(e.target.value) }} /></Field></div></div>
    {query.isPending && <Loading />}{query.isError && <Failure error={query.error} retry={() => void query.refetch()} />}
    {query.data && <>
      <Stats stats={Object.entries(analyticsLabels).map(([key, label]) => [label, query.data![key as keyof typeof analyticsLabels]])} />
      <section className="surface form-card"><h2>تأكيدات الوصول حسب اليوم</h2>
        {participation.length ? <ul className="participation-list">{participation.map(d => <li key={d.day}>
          <span>{dateLabel(d.day)}</span><span className="participation-bar" aria-hidden="true">
            <span style={{ width: (100 * d.reported / largest) + '%' }} />
          </span><strong>{d.reported}</strong>
        </li>)}</ul> : <p className="subtle">لا توجد أعداد وصول قابلة للعرض في هذا النطاق.</p>}
      </section>
    </>}
  </div>
}
export function NotificationsAdmin() {
  const query = useResidenceQuery<NotificationHealth>('jamaa_notification_health')
  return <div className="stack"><Heading title="إدارة الإشعارات" sub="يرسل النظام التذكيرات وفق تفضيلات الطلاب. تُدار الرسائل العامة من الإعلانات." />
    {query.isPending && <Loading />}{query.isError && <Failure error={query.error} retry={() => void query.refetch()} />}
    {query.data && <Stats stats={[['إشعارات اليوم', query.data.today], ['الإشعارات غير المقروءة', query.data.unread],
      ['آخر معالجة', query.data.last_tick ? dateLabel(query.data.last_tick) + ' · ' + timeLabel(query.data.last_tick) : null]]} />}
    <div className="actions"><Link to="/admin/announcements" className={buttonClass()}>إعلان مع إشعار</Link>
      <Link to="/admin/settings" className={buttonClass('outline')}>إعدادات إشعار التجمع</Link></div></div>
}
type NotificationHealth = { today: number; unread: number; last_tick: string | null }
