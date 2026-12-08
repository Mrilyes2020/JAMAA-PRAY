import { useState } from 'react'
import { ArrowLeft, Bell, CalendarDays, CalendarPlus, Clock3, Footprints, LockKeyhole, MapPin, UsersRound } from 'lucide-react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { useAction, useClock, useOnline, useResidenceQuery, useSchedule } from '../app/coordination'
import { useMembership, useProfile, useSession } from '../app/session'
import { AthkarList } from '../components/athkar'
import { Button, Dialog, Empty, Failure, Feedback, Heading, Loading, buttonClass } from '../components/ui'
import { supabase, type Announcement, type Duty, type Inbox, type Lesson } from '../lib/backend'
import { downloadIcs, toIcs } from '../lib/calendar'
import { allPrayers, attendanceNames, availableActions, countdown, dateKey, dateLabel, extraPrayers, firstOfWeek, isLive, moveDay, nextPrayer,
  opensAt, prayerLabel, prayerNames, prayers, stateNames, timeLabel, type Prayer, type PrayerSession, type Rules } from '../lib/prayers'
import { Field, PasswordField } from './auth'
import { PushPreferences, stopDevicePush } from '../features/notifications/push'
import { TelegramLink } from '../features/telegram/link'

const icons = { INTENDING: UsersRound, ON_THE_WAY: Footprints, PRESENT: MapPin, LEFT: ArrowLeft, WITHDRAWN: ArrowLeft }
export function Counts({ prayer }: { prayer: PrayerSession }) {
  const items = [
    [UsersRound, prayer.counts.intending, 'ينوون الحضور'],
    [Footprints, prayer.counts.way, 'في الطريق'],
    [MapPin, prayer.counts.present, 'أكدوا وجودهم بالمصلى'],
  ] as const
  return <div className="counts">{items.map(([Icon, count, label]) =>
    <div key={label}><Icon size={19} /><strong>{count}</strong><span>{label}</span></div>)}</div>
}
export function PrayerStatus({ prayer, now }: { prayer: PrayerSession; now: number }) {
  const waiting = ['SCHEDULED', 'GATHERING'].includes(prayer.state) && now >= Date.parse(prayer.at)
  const text = prayer.state === 'SCHEDULED' && prayer.booking_open && now >= opensAt(prayer) ? 'تأكيد الحضور مفتوح' : stateNames[prayer.state]
  return <span className={'status state-' + prayer.state.toLowerCase()}>
    {waiting ? 'لم يتم تأكيد بدء الجماعة' : text}</span>
}
function AttendanceActions({ prayer, rules, now, quick = false }: { prayer: PrayerSession; rules: Rules; now: number; quick?: boolean }) {
  const change = useAction('jamaa_attend')
  const online = useOnline()
  const choices = availableActions(prayer, rules, now).filter(a => !quick || a === 'INTENDING')
  const last = change.variables?.requested
  return <>
    {!quick && prayer.mine !== 'NONE' && prayer.mine !== 'WITHDRAWN' && <p className="my-status">حالتك · {attendanceNames[prayer.mine]}</p>}
    {!quick && isLive(prayer) && now < opensAt(prayer) &&
      <p className="notice-inline"><LockKeyhole size={18} /> يفتح التأكيد {dateLabel(new Date(opensAt(prayer)).toISOString())} · {timeLabel(opensAt(prayer))}</p>}
    {!quick && ['SCHEDULED', 'GATHERING'].includes(prayer.state) && !prayer.booking_open &&
      <p className="notice-inline"><LockKeyhole size={18} /> أغلقت الإدارة تأكيد النية لهذه الصلاة.</p>}
    {choices.length > 0 && <div className="actions attendance-actions">{choices.map(option => {
      const Icon = icons[option]
      return <Button key={option} variant={option === 'INTENDING' || option === 'PRESENT' ? 'solid' : 'outline'}
        disabled={!online || change.isPending} onClick={() => change.mutate({ s: prayer.id, requested: option })}>
        <Icon size={19} /> {quick ? 'تأكيد الحضور' : attendanceNames[option]}</Button>
    })}</div>}
    <Feedback error={change.error} success={change.isSuccess ? (last === 'ON_THE_WAY' ?
      'تم إخبار الموجودين بأنك في الطريق. قد تبدأ الجماعة في موعدها المحدد.' : 'تم تحديث حالتك.') : undefined} />
  </>
}
export function PrayerCard({ prayer, rules, now, hero = false, controls = false, duties = [] }: {
  prayer: PrayerSession; rules: Rules; now: number; hero?: boolean; controls?: boolean; duties?: Duty[];
}) {
  const userId = useSession()?.user.id
  const assigned = duties.filter(duty => duty.session_id === prayer.id)
  return <article className={hero ? 'surface prayer-hero' : 'surface prayer-card'}>
    <div className="prayer-head"><div>
      {hero && <p className="card-kicker"><Clock3 size={18} /> الصلاة القادمة أو الجارية</p>}
      <h2>صلاة {prayerLabel(prayer.prayer, prayer.prayer_date)}</h2><p>{dateLabel(prayer.prayer_date)}</p></div>
      <PrayerStatus prayer={prayer} now={now} />
    </div>
    <div className="prayer-time"><div><span>موعد إقامة الصلاة</span><strong dir="ltr">{timeLabel(prayer.at)}</strong></div>
      {prayer.adhan && <div><span>وقت الأذان</span><b dir="ltr">{timeLabel(prayer.adhan)}</b></div>}
      {['SCHEDULED', 'GATHERING'].includes(prayer.state) && <span className="countdown">{countdown(prayer.at, now)}</span>}
    </div>
    {assigned.length > 0 && <p className="subtle">{assigned.map(duty =>
      (duty.duty === 'imam' ? 'الإمام: ' : 'المؤذن: ') + duty.full_name).join(' · ')}</p>}
    {assigned.filter(duty => duty.user_id === userId).map(duty => <p key={duty.duty} className="my-status">
      أنت مكلّف ب{duty.duty === 'imam' ? 'الإمامة' : 'الأذان'} في هذه الصلاة
    </p>)}
    {prayer.state === 'COMPLETED' && <Link to={'/app/athkar?prayer=' + prayer.prayer}>أذكار بعد الصلاة</Link>}
    {prayer.state === 'CANCELLED' && <p>تم إلغاء الجماعة المبرمجة في المصلى لهذه الصلاة.{prayer.reason && ' ' + prayer.reason}</p>}
    {prayer.state === 'EXPIRED' && <p>مرّت مهلة التنسيق دون تأكيد إقامة الجماعة.</p>}
    {['SCHEDULED', 'GATHERING'].includes(prayer.state) && now >= Date.parse(prayer.at) &&
      <p>حان الموعد المبرمج، ولم يتم تأكيد بدء الجماعة بعد.</p>}
    {isLive(prayer) && <Counts prayer={prayer} />}
    {!hero && controls && isLive(prayer) && !Object.values(prayer.counts).some(Boolean) &&
      <p className="subtle">لم يؤكد أحد حضوره بعد. يمكنك أن تكون أول من يؤكد حضوره.</p>}
    {!hero && controls && isLive(prayer) && !prayer.counts.present &&
      <p className="subtle">لا يوجد حاليًا أي طالب أكد وصوله للمصلى.</p>}
    {controls && <AttendanceActions prayer={prayer} rules={rules} now={now} />}
  </article>
}
export function AnnouncementList({ list }: { list: Announcement[] }) {
  return list.length ? <div className="stack">{list.map(a => <article key={a.id} className="surface announcement">
    <div className="actions">{a.pinned && <span className="status">مثبت</span>}{a.urgent && <span className="status state-cancelled">عاجل</span>}</div>
    <h2>{a.title}</h2><p className="preserve-space">{a.content}</p><small>{dateLabel(a.starts_at)}</small>
  </article>)}</div> : <Empty>لا توجد إعلانات منشورة حاليًا.</Empty>
}
function DayList({ day, rows, now, rules }: { day: string; rows: PrayerSession[]; now: number; rules: Rules }) {
  const order = [...prayers, ...extraPrayers.filter(p => rows.some(row => row.prayer === p && row.prayer_date === day))]
  return <div className="surface day-list">{order.map(name => {
    const prayer = rows.find(row => row.prayer === name && row.prayer_date === day)
    return <div className="prayer-row" key={name}>
      <div><h3>{prayer ? <Link to={'/app/prayer/' + prayer.id}>صلاة {prayerLabel(name, day)}</Link> : 'صلاة ' + prayerLabel(name, day)}</h3>
        {prayer ? <PrayerStatus prayer={prayer} now={now} /> : <small>غير مبرمجة</small>}</div>
      {prayer && <div className="prayer-row-end"><strong dir="ltr">{timeLabel(prayer.at)}</strong>
        {isLive(prayer) && <small>{prayer.counts.intending} ينوون الحضور</small>}
        <AttendanceActions prayer={prayer} rules={rules} now={now} quick /></div>}
    </div>
  })}</div>
}
export function Dashboard() {
  const nowLocal = useClock()
  const day = dateKey(nowLocal)
  const from = moveDay(day, -1)
  const to = moveDay(day, 7)
  const schedule = useSchedule(from, to)
  const duties = useResidenceQuery<Duty[]>('jamaa_duties', { from_day: from, to_day: to })
  const announcements = useResidenceQuery<Announcement[]>('jamaa_announcements')
  const { room } = useMembership()
  const now = useClock(schedule.data?.now, schedule.dataUpdatedAt)
  if (schedule.isPending) return <Loading />
  if (!schedule.data) return <Failure error={schedule.error} retry={() => void schedule.refetch()} />
  const next = nextPrayer(schedule.data.sessions, now, schedule.data.rules)
  return <div className="stack">
    <Heading title="السلام عليكم ورحمة الله وبركاته" sub={room} />
    {schedule.isError && <Failure error={schedule.error} retry={() => void schedule.refetch()} />}
    {next ? <PrayerCard prayer={next} rules={schedule.data.rules} now={now} hero controls duties={duties.data} /> :
      <Empty>{schedule.data.sessions.length ? 'لا توجد صلاة قادمة في الأيام المعروضة.' : 'لم يتم نشر برنامج الصلوات بعد.'}</Empty>}
    {announcements.data?.length ? <AnnouncementList list={announcements.data.slice(0, 1)} /> : null}
    <Heading title="صلوات اليوم" sub={dateLabel(day)}
      action={<Link className={buttonClass('outline')} to="/app/schedule"><CalendarDays size={18} /> الأسبوع</Link>} />
    <DayList day={day} rows={schedule.data.sessions} now={now} rules={schedule.data.rules} />
    <small className="subtle">آخر مزامنة {timeLabel(schedule.dataUpdatedAt)}</small>
  </div>
}
export function StudentSchedule() {
  const [week, setWeek] = useState(() => firstOfWeek(dateKey()))
  const schedule = useSchedule(week)
  const { room } = useMembership()
  const sessions = schedule.data?.sessions ?? []
  const now = useClock(schedule.data?.now, schedule.dataUpdatedAt)
  return <div className="stack"><Heading title="المواقيت" sub="مواعيد إقامة الصلاة في مصلى الإقامة، بتوقيت الجزائر." />
    <div className="toolbar"><Button variant="outline" onClick={() => setWeek(moveDay(week, -7))}>الأسبوع السابق</Button>
      <strong>{dateLabel(week)} – {dateLabel(moveDay(week, 6))}</strong>
      <Button variant="outline" onClick={() => setWeek(moveDay(week, 7))}>الأسبوع التالي</Button>
      <Button variant="outline" disabled={!sessions.some(isLive)} onClick={() => downloadIcs('jamaa-' + week + '.ics', toIcs(sessions, room))}>
        <CalendarPlus size={18} /> إضافة الأسبوع إلى التقويم
      </Button></div>
    <Field label="اختيار تاريخ بداية العرض"><input type="date" value={week} onChange={e => { if (e.target.value) setWeek(e.target.value) }} /></Field>
    {schedule.isPending && <Loading />}
    {schedule.isError && <Failure error={schedule.error} retry={() => void schedule.refetch()} />}
    {schedule.data && !schedule.data.sessions.length && <Empty>لم يتم نشر برنامج الصلوات لهذا الأسبوع.</Empty>}
    {schedule.data && schedule.data.sessions.length > 0 && Array.from({ length: 7 }, (_, i) => moveDay(week, i)).map(day =>
      <section key={day} className="stack"><h2>{dateLabel(day)}</h2><DayList day={day} rows={schedule.data.sessions} now={now} rules={schedule.data.rules} /></section>)}
  </div>
}
export function PrayerDetails() {
  const { id } = useParams()
  const query = useResidenceQuery<{ prayer: PrayerSession; rules: Rules; now: string } | null>('jamaa_prayer', { s: id })
  const now = useClock(query.data?.now, query.dataUpdatedAt)
  if (query.isPending) return <Loading />
  if (query.isError) return <Failure error={query.error} retry={() => void query.refetch()} />
  if (!query.data?.prayer) return <Empty>هذه الصلاة غير متاحة.</Empty>
  return <PrayerDetailsContent prayer={query.data.prayer} rules={query.data.rules} now={now} />
}
function PrayerDetailsContent({ prayer, rules, now }: { prayer: PrayerSession; rules: Rules; now: number }) {
  const { room } = useMembership()
  const duties = useResidenceQuery<Duty[]>('jamaa_duties', { from_day: prayer.prayer_date, to_day: prayer.prayer_date })
  return <div className="stack"><Heading title="تفاصيل الصلاة" action={<Link className={buttonClass('outline')} to="/app/schedule">المواقيت</Link>} />
    <PrayerCard prayer={prayer} rules={rules} now={now} controls duties={duties.data} />
    {isLive(prayer) && <div className="actions"><Button variant="outline"
      onClick={() => downloadIcs('jamaa-' + prayer.prayer_date + '-' + prayer.prayer + '.ics', toIcs([prayer], room))}>
      <CalendarPlus size={18} /> إضافة إلى التقويم
    </Button></div>}
    <p className="subtle">الأعداد مبنية على تأكيدات الطلاب. يمكنك الذهاب إلى المصلى حتى لو لم تؤكد حضورك.</p></div>
}
export function AthkarPage() {
  const [params] = useSearchParams()
  const prayer = params.get('prayer') ?? undefined
  return <div className="stack"><Heading title="أذكار بعد الصلاة" />
    <AthkarList key={prayer} prayer={prayer} />
  </div>
}
type HistoryEntry = { prayer: Prayer; prayer_date: string }
export function HistoryPage() {
  const [week, setWeek] = useState(() => firstOfWeek(dateKey()))
  const [confirm, setConfirm] = useState(false)
  const end = moveDay(week, 6)
  const history = useResidenceQuery<HistoryEntry[]>('jamaa_my_history', { from_day: week, to_day: end })
  const clear = useAction('jamaa_my_history_clear')
  const online = useOnline()
  const records = history.data ?? []
  const days = Array.from({ length: 7 }, (_, i) => moveDay(week, i))
  const columns = [...prayers, ...extraPrayers.filter(p => records.some(record => record.prayer === p))]
  return <div className="stack">
    <Heading title="سجلي في المصلى" sub="يظهر لك وحدك. لا تراه الإدارة ولا الطلاب." />
    <div className="toolbar">
      <Button variant="outline" onClick={() => setWeek(moveDay(week, -7))}>الأسبوع السابق</Button>
      <strong>{dateLabel(week)} – {dateLabel(end)}</strong>
      <Button variant="outline" onClick={() => setWeek(moveDay(week, 7))}>الأسبوع التالي</Button>
    </div>
    <Field label="اختيار تاريخ بداية العرض"><input type="date" value={week}
      onChange={e => { if (e.target.value) setWeek(e.target.value) }} /></Field>
    {history.isPending && <Loading />}
    {history.isError && <Failure error={history.error} retry={() => void history.refetch()} />}
    {history.data && <>
      <p>حضرت {records.length} صلاة في المصلى هذا الأسبوع</p>
      <div className="surface table-scroll" tabIndex={0} aria-label="سجل الحضور الأسبوعي"><table>
        <thead><tr><th scope="col">اليوم</th>
          {columns.map(p => <th scope="col" key={p}>{p === 'dhuhr' ? 'الظهر / الجمعة' : prayerNames[p]}</th>)}
        </tr></thead>
        <tbody>{days.map(day => <tr key={day}><th scope="row">{dateLabel(day)}</th>
          {columns.map(p => {
            const present = records.some(record => record.prayer === p && record.prayer_date === day)
            return <td key={p} aria-label={prayerLabel(p, day) + (present ? '، حضرت' : '، بلا تسجيل')}>{present ? '✓' : '—'}</td>
          })}
        </tr>)}</tbody>
      </table></div>
    </>}
    <div className="actions"><Button variant="danger" disabled={!online} onClick={() => { clear.reset(); setConfirm(true) }}>مسح سجلي</Button></div>
    <Feedback success={clear.isSuccess ? 'تم مسح سجلك.' : undefined} />
    <Dialog open={confirm} onOpenChange={open => { if (!clear.isPending) setConfirm(open) }}
      title="هل تريد مسح سجلك؟" description="سيُحذف سجلك الشخصي في هذه الإقامة لجميع الأسابيع.">
      <div className="actions">
        <Button variant="danger" disabled={!online || clear.isPending}
          onClick={() => clear.mutate({}, { onSuccess: () => setConfirm(false) })}>تأكيد المسح</Button>
        <Button variant="outline" disabled={clear.isPending} onClick={() => setConfirm(false)}>رجوع</Button>
      </div>
      <Feedback error={clear.error} />
    </Dialog>
  </div>
}
export function LessonsPage() {
  const query = useResidenceQuery<Lesson[]>('jamaa_lessons')
  const intend = useAction('jamaa_lesson_intend')
  const now = useClock()
  const online = useOnline()
  return <div className="stack"><Heading title="الحلقات والدروس" />
    {query.isPending && <Loading />}
    {query.isError && <Failure error={query.error} retry={() => void query.refetch()} />}
    {query.data?.length === 0 && <Empty>لا توجد حلقات أو دروس في الفترة المعروضة.</Empty>}
    <Feedback error={intend.error} success={intend.isSuccess ? 'تم تحديث نية الحضور.' : undefined} />
    {query.data?.map(lesson => <article key={lesson.id} className="surface form-card">
      <div className="prayer-head"><div><h2>{lesson.title}</h2>{lesson.teacher && <p>{lesson.teacher}</p>}</div>
        {lesson.cancelled && <span className="status state-cancelled">ملغاة</span>}</div>
      <p>{dateLabel(lesson.starts_at)} · {timeLabel(lesson.starts_at)}
        {lesson.after_prayer && ' · بعد صلاة ' + prayerLabel(lesson.after_prayer, dateKey(Date.parse(lesson.starts_at)))}</p>
      {lesson.description && <p className="preserve-space">{lesson.description}</p>}
      <p>{lesson.count} ينوون الحضور</p>
      <div className="actions"><Button variant={lesson.mine ? 'outline' : 'solid'}
        disabled={lesson.cancelled || Date.parse(lesson.starts_at) <= now || !online || intend.isPending}
        onClick={() => intend.mutate({ l: lesson.id, going: !lesson.mine })}>
        {lesson.mine ? 'إلغاء نيتي' : 'سأحضر إن شاء الله'}
      </Button></div>
    </article>)}
  </div>
}
export function InboxPage() {
  const query = useResidenceQuery<Inbox>('jamaa_inbox')
  const mark = useAction<Inbox>('jamaa_inbox')
  const online = useOnline()
  return <div className="stack"><Heading title="الإشعارات" sub={query.data ? query.data.unread + ' غير مقروءة' : undefined}
    action={<Button variant="outline" disabled={!online || !query.data?.unread || mark.isPending} onClick={() => mark.mutate({ mark_all: true })}>قراءة الكل</Button>} />
    {query.isPending && <Loading />}{query.isError && <Failure error={query.error} retry={() => void query.refetch()} />}
    {query.data?.items.length === 0 && <Empty><Bell size={24} /> لا توجد إشعارات بعد.</Empty>}
    <Feedback error={mark.error} />
    {query.data?.items.map(n => <article className={'surface notice-card' + (n.read_at ? '' : ' unread')} key={n.id}>
      <h2>{n.title}</h2><p>{n.message}</p><small>{dateLabel(n.created_at)} · {timeLabel(n.created_at)}</small>
      <div className="actions">
        {!n.read_at && <Button variant="ghost" disabled={!online || mark.isPending} onClick={() => mark.mutate({ mark_id: n.id })}>تعليم كمقروء</Button>}
        {n.session_id && <Link className={buttonClass('outline')} to={'/app/prayer/' + n.session_id}
          onClick={() => { if (!n.read_at && online) mark.mutate({ mark_id: n.id }) }}>تفاصيل الصلاة</Link>}
      </div></article>)}</div>
}
export function StudentAnnouncements() {
  const query = useResidenceQuery<Announcement[]>('jamaa_announcements')
  return <div className="stack"><Heading title="إعلانات المصلى" />
    {query.isPending ? <Loading /> : query.isError ? <Failure error={query.error} retry={() => void query.refetch()} /> :
      <AnnouncementList list={query.data} />}</div>
}
export function ReportPage() {
  const action = useAction('jamaa_report')
  const [kind, setKind] = useState('problem')
  const [body, setBody] = useState('')
  return <div className="stack narrow"><Heading title="الإبلاغ عن مشكلة" sub="تصل الرسالة إلى إدارة إقامتك." />
    <form className="surface form-card" onSubmit={e => { e.preventDefault(); action.mutate({ kind, body }, { onSuccess: () => setBody('') }) }}>
      <Field label="نوع البلاغ"><select value={kind} onChange={e => setKind(e.target.value)}><option value="problem">مشكلة</option><option value="suggestion">اقتراح</option></select></Field>
      <Field label="تفاصيل البلاغ"><textarea required minLength={3} maxLength={2000} value={body} onChange={e => setBody(e.target.value)} /></Field>
      <Button type="submit" disabled={action.isPending}>إرسال البلاغ</Button>
      <Feedback error={action.error} success={action.isSuccess ? 'تم إرسال البلاغ.' : undefined} /></form></div>
}
export function ProfilePage() {
  const profile = useProfile()
  const session = useSession()
  const loc = useLocation()
  const save = useAction('jamaa_profile_save')
  const deletion = useAction('jamaa_report')
  const [confirm, setConfirm] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [feedback, setFeedback] = useState<{ error?: unknown; success?: string }>({})
  const [busy, setBusy] = useState(false)
  const realEmail = session?.user.email && !session.user.email.endsWith('@identity.invalid') ? session.user.email : undefined
  async function accountUpdate(input: { email: string } | { password: string }) {
    if (!supabase) return
    setBusy(true); setFeedback({})
    try {
      const { error } = await supabase.auth.updateUser(input, { emailRedirectTo: new URL('/app/profile', location.origin).href })
      if (error) throw error
      if ('password' in input) {
        setPassword('')
        await supabase.auth.signOut({ scope: 'others' })
      } else setEmail('')
      setFeedback({ success: 'email' in input ? 'تم إرسال رابط التأكيد إلى بريدك.' : 'تم حفظ كلمة المرور.' })
    } catch (error) { setFeedback({ error }) } finally { setBusy(false) }
  }
  return <div className="stack narrow"><Heading title="حسابي" action={<Link className={buttonClass('outline')} to="/app/settings">الإعدادات</Link>} />
    {profile.data && <form className="surface form-card" key={profile.data.id} onSubmit={e => {
      e.preventDefault(); save.mutate({ name: new FormData(e.currentTarget).get('name') })
    }}>
      <Field label="الاسم واللقب"><input name="name" required minLength={2} maxLength={100} defaultValue={profile.data.full_name} /></Field>
      <p>اسم المستخدم <b dir="ltr">{profile.data.username}</b></p>
      <Button type="submit" disabled={save.isPending}>حفظ الاسم</Button>
      <Feedback error={save.error} success={save.isSuccess ? 'تم حفظ الاسم.' : undefined} />
    </form>}
    {loc.state?.emailSent && <p className="feedback success">أرسلنا رابط التأكيد إلى بريدك.</p>}
    <form className="surface form-card" onSubmit={e => { e.preventDefault(); void accountUpdate({ email }) }}>
      <h2>بريد الاسترجاع</h2>{realEmail && <p dir="ltr">{realEmail}</p>}
      <Field label="بريد الاسترجاع الجديد"><input type="email" dir="ltr" value={email} onChange={e => setEmail(e.target.value)} required /></Field>
      <Button type="submit" disabled={busy}>إرسال رابط التأكيد</Button></form>
    <form className="surface form-card" onSubmit={e => {
      e.preventDefault()
      if (new TextEncoder().encode(password).length > 72) { setFeedback({ error: new Error('INVALID_INPUT') }); return }
      void accountUpdate({ password })
    }}>
      <PasswordField label="كلمة المرور الجديدة">{visible => <input type={visible ? 'text' : 'password'} autoComplete="new-password"
        value={password} minLength={8} required onChange={e => setPassword(e.target.value)} />}</PasswordField>
      <Button type="submit" disabled={busy}>تغيير كلمة المرور</Button></form>
    <Feedback {...feedback} />
    <div className="actions"><Button variant="outline" onClick={() => {
      void stopDevicePush().catch(() => undefined).then(() => supabase?.auth.signOut({ scope: 'global' }))
        .then(result => { if (result?.error) setFeedback({ error: result.error }) })
    }}>تسجيل الخروج</Button>
    <Button variant="danger" onClick={() => setConfirm(true)}>طلب حذف الحساب</Button></div>
    <Feedback error={deletion.error} success={deletion.isSuccess ? 'تم إرسال طلب حذف الحساب.' : undefined} />
    <Dialog open={confirm} onOpenChange={setConfirm} title="طلب حذف الحساب" description="تتلقى إدارة الإقامة الطلب لمراجعته.">
      <Button variant="danger" disabled={deletion.isPending} onClick={() => deletion.mutate({
        kind: 'deletion', body: 'أطلب حذف حسابي والبيانات المرتبطة به.',
      }, { onSettled: () => setConfirm(false) })}>إرسال طلب الحذف</Button>
    </Dialog>
  </div>
}

type Preferences = { reminders: Prayer[]; openings: boolean; gathering: boolean; changes: boolean; announcements: boolean }
const toggles = { openings: 'فتح تأكيد الحضور', gathering: 'بدء التجمع', changes: 'تعديل الموعد والإلغاء', announcements: 'إعلانات الإدارة' } as const
function PreferencesForm({ initial }: { initial: Preferences }) {
  const [data, setData] = useState(initial)
  const save = useAction('jamaa_preferences')
  return <form className="surface form-card" onSubmit={e => { e.preventDefault(); save.mutate({ options: data }) }}>
    <h2>تفضيلات الإشعارات</h2>
    <fieldset><legend>التذكير قبل موعد الإقامة بـ15 دقيقة</legend><div className="actions">
      {allPrayers.map(p => <label key={p} className="check"><input type="checkbox" checked={data.reminders.includes(p)}
        onChange={() => setData(v => ({ ...v, reminders: v.reminders.includes(p) ? v.reminders.filter(q => p !== q) : [...v.reminders, p] }))} />
        {prayerNames[p]}</label>)}</div></fieldset>
    {Object.entries(toggles).map(([key, label]) => {
      const field = key as keyof typeof toggles
      return <label key={key} className="check"><input type="checkbox" checked={data[field]}
        onChange={e => setData({ ...data, [field]: e.target.checked })} /> {label}</label>
    })}
    <Button type="submit" disabled={save.isPending}>حفظ التفضيلات</Button>
    <Feedback error={save.error} success={save.isSuccess ? 'تم حفظ التفضيلات.' : undefined} />
  </form>
}
export function Settings({ theme, onTheme }: { theme: string; onTheme: (value: string) => void }) {
  const query = useResidenceQuery<Preferences>('jamaa_preferences')
  const { role } = useMembership()
  return <div className="stack narrow"><Heading title="الإعدادات الشخصية" />
    <div className="surface form-card"><Field label="مظهر التطبيق"><select value={theme} onChange={e => onTheme(e.target.value)}>
      <option value="system">حسب الجهاز</option><option value="light">فاتح</option><option value="dark">داكن</option>
    </select></Field></div>
    {query.isPending ? <Loading /> : query.isError ? <Failure error={query.error} retry={() => void query.refetch()} /> :
      <PreferencesForm initial={query.data} />}
    <PushPreferences />
    {role !== 'student' && <TelegramLink />}
    <div className="surface form-card"><h2>أضف جماعة إلى شاشة هاتفك الرئيسية</h2>
      <p>من قائمة المتصفح على Android اختر تثبيت التطبيق. على iPhone افتح الموقع في Safari ومن قائمة المشاركة اختر إضافة إلى الشاشة الرئيسية.</p></div>
  </div>
}
