import { useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAction, useClock, useOnline, useResidenceQuery, useSchedule } from '../app/coordination'
import { useMembership } from '../app/session'
import { Button, Dialog, Empty, Failure, Feedback, Heading, Loading, buttonClass } from '../components/ui'
import { fillWeek } from '../lib/adhan'
import { rpc, type Duty, type ResidenceConfig } from '../lib/backend'
import { allPrayers, dateKey, dateLabel, extraPrayers, firstOfWeek, makeWeek, moveDay, nextPrayer, prayerLabel, prayerNames, prayers, timeInput, timeLabel,
  weekFromSessions, type PrayerSession, type Rules, type Schedule, type WeekEntry } from '../lib/prayers'
import { Field } from './auth'
import { PrayerCard, PrayerStatus } from './student'

const labels = {
  gather: 'جاري التجمع', start: 'بدأت الصلاة', complete: 'انتهت الصلاة', correct: 'تصحيح الحالة',
  cancel: 'إلغاء الجماعة', restore: 'إعادة برمجة الجماعة', change: 'تعديل الموعد',
  close_booking: 'إغلاق تأكيد الحضور', open_booking: 'إعادة فتح تأكيد الحضور',
} as const
type Control = keyof typeof labels
export function SessionControls({ prayer, now, rules, admin }: { prayer: PrayerSession; now: number; rules: Rules; admin: boolean }) {
  const mutation = useAction('jamaa_control')
  const online = useOnline()
  const [selected, select] = useState<Control>()
  const [value, setValue] = useState('')
  const [adhan, setAdhan] = useState('')
  const at = Date.parse(prayer.at)
  const beforeDeadline = now < at + rules.grace * 60_000
  const waiting = ['SCHEDULED', 'GATHERING'].includes(prayer.state) && beforeDeadline
  const current = waiting && now >= at - rules.arrival_before * 60_000
  const actions: Control[] = []
  if (current) {
    if ((prayer.marked_state ?? prayer.state) === 'SCHEDULED') actions.push('gather')
    actions.push('start')
  }
  if (prayer.state === 'STARTED') actions.push('complete')
  if (beforeDeadline && ['STARTED', 'COMPLETED', 'GATHERING'].includes(prayer.marked_state ?? prayer.state)) actions.push('correct')
  if (admin && waiting) {
    actions.push('change', 'cancel')
    if (prayer.booking_open) actions.push('close_booking')
    else if (now >= at - 48 * 3600_000) actions.push('open_booking')
  }
  if (admin && prayer.state === 'CANCELLED' && now < at) actions.push('restore')
  return <>
    <div className="actions">{actions.map(action => <Button key={action} disabled={!online || mutation.isPending}
      variant={action === 'start' || action === 'complete' ? 'solid' : action === 'cancel' ? 'danger' : 'outline'}
      onClick={() => { mutation.reset(); select(action); setValue(action === 'change' ? timeInput(prayer.at) : ''); setAdhan(prayer.adhan ? timeInput(prayer.adhan) : '') }}>
      {labels[action]}</Button>)}</div>
    <Feedback error={mutation.error} success={mutation.isSuccess ? 'تم تحديث حالة الصلاة.' : undefined} />
    <Dialog open={!!selected} onOpenChange={open => { if (!open && !mutation.isPending) select(undefined) }}
      title={selected === 'cancel' ? 'هل تريد إلغاء الجماعة المبرمجة لصلاة ' + prayerLabel(prayer.prayer, prayer.prayer_date) + '؟' : selected ? labels[selected] : ''}
      description={selected === 'change' ? 'إذا تغيّر الموعد، يُبلّغ المعنيون حسب تفضيلاتهم ويؤكدون الحضور من جديد.' :
        selected === 'correct' ? 'يُحفظ سبب التصحيح في سجل الإدارة.' : 'سيظهر التحديث للطلاب في الإقامة.'}>
      <form className="stack" onSubmit={e => {
        e.preventDefault()
        mutation.mutate({ s: prayer.id, action: selected, expected: prayer.revision, value: value || null,
          adhan_time: adhan || null }, { onSettled: () => select(undefined) })
      }}>
        {selected === 'cancel' && <Field label="سبب الإلغاء (اختياري)"><input maxLength={300} list="cancellation-reasons" value={value} onChange={e => setValue(e.target.value)} />
          <datalist id="cancellation-reasons"><option value="تعذر تنظيم الجماعة" /><option value="المصلى غير متاح" /><option value="تغيير في البرنامج" /></datalist></Field>}
        {selected === 'correct' && <Field label="سبب التصحيح"><textarea minLength={3} maxLength={300} required value={value} onChange={e => setValue(e.target.value)} /></Field>}
        {selected === 'change' && <div className="two-columns"><Field label="وقت الإقامة"><input type="time" required value={value} onChange={e => setValue(e.target.value)} /></Field>
          <Field label="وقت الأذان (اختياري)"><input type="time" value={adhan} onChange={e => setAdhan(e.target.value)} /></Field></div>}
        <div className="actions"><Button type="submit" disabled={mutation.isPending || !online} variant={selected === 'cancel' ? 'danger' : 'solid'}>تأكيد</Button>
          <Button variant="outline" disabled={mutation.isPending} onClick={() => select(undefined)}>رجوع</Button></div>
      </form>
    </Dialog>
  </>
}
export function LivePanel({ admin = false, overview = false }: { admin?: boolean; overview?: boolean }) {
  const local = useClock()
  const day = dateKey(local)
  const from = moveDay(day, -1)
  const to = moveDay(day, 6)
  const query = useSchedule(from, to)
  const duties = useResidenceQuery<Duty[]>('jamaa_duties', { from_day: from, to_day: to })
  const now = useClock(query.data?.now, query.dataUpdatedAt)
  if (query.isPending) return <Loading />
  if (!query.data) return <Failure error={query.error} retry={() => void query.refetch()} />
  const next = nextPrayer(query.data.sessions, now, query.data.rules)
  const recentlyComplete = query.data.sessions.find(s => s.state === 'COMPLETED' && now < Date.parse(s.at) + query.data!.rules.grace * 60_000)
  const selected = next && Date.parse(next.at) <= now + query.data.rules.arrival_before * 60_000 ? next : recentlyComplete ?? next
  return <div className="stack">
    {!overview && <Heading title="إدارة الجماعة المباشرة" sub="أكد بدء الجماعة عند بدايتها، ثم أغلق الجلسة عند انتهائها." />}
    {query.isError && <Failure error={query.error} retry={() => void query.refetch()} />}
    {selected ? <><PrayerCard prayer={selected} rules={query.data.rules} now={now} hero duties={duties.data} />
      <div className="surface form-card"><SessionControls key={selected.id} prayer={selected} now={now} rules={query.data.rules} admin={admin} /></div>
      {next && next.id !== selected.id && <p>الجماعة القادمة: صلاة {prayerLabel(next.prayer, next.prayer_date)} · {timeLabel(next.at)}</p>}</> :
      <Empty>لا توجد صلاة مبرمجة في الفترة المعروضة.</Empty>}
  </div>
}
const dutyFields = [['imam', 'الإمام'], ['muezzin', 'المؤذن']] as const

export function DutiesPage() {
  const local = useClock()
  const from = dateKey(local)
  const to = moveDay(from, 6)
  const schedule = useSchedule(from, to)
  const duties = useResidenceQuery<Duty[]>('jamaa_duties', { from_day: from, to_day: to })
  const candidates = useResidenceQuery<{ id: string; full_name: string }[]>('jamaa_duty_candidates')
  const assign = useAction('jamaa_duty_assign')
  const now = useClock(schedule.data?.now, schedule.dataUpdatedAt)
  const online = useOnline()
  const pending = [schedule, duties, candidates].some(query => query.isPending)
  const failure = [schedule, duties, candidates].find(query => query.isError)
  const sessions = schedule.data?.sessions.filter(s => ['SCHEDULED', 'GATHERING'].includes(s.state) && Date.parse(s.at) > now) ?? []
  return <div className="stack"><Heading title="الإمامة والأذان" sub="تعيين الإمام والمؤذن للصلوات القادمة خلال سبعة أيام." />
    {pending && <Loading />}
    {failure && <Failure error={failure.error} retry={() => void failure.refetch()} />}
    <Feedback error={assign.error} success={assign.isSuccess ? 'تم تحديث التكليف.' : undefined} />
    {!pending && !failure && (sessions.length ? sessions.map(prayer => <article key={prayer.id} className="surface form-card">
      <div><h2>صلاة {prayerLabel(prayer.prayer, prayer.prayer_date)}</h2>
        <p>{dateLabel(prayer.prayer_date)} · {timeLabel(prayer.at)}</p></div>
      <div className="two-columns">{dutyFields.map(([duty, label]) => {
        const current = duties.data?.find(item => item.session_id === prayer.id && item.duty === duty)
        return <Field key={duty} label={label}><select value={current?.user_id ?? ''} disabled={!online || assign.isPending}
          onChange={e => assign.mutate({ s: prayer.id, duty, member: e.target.value || null })}>
          <option value="">— بدون تكليف —</option>
          {current && !candidates.data?.some(candidate => candidate.id === current.user_id) &&
            <option value={current.user_id} disabled>{current.full_name}</option>}
          {candidates.data?.map(candidate => <option key={candidate.id} value={candidate.id}>{candidate.full_name}</option>)}
        </select></Field>
      })}</div>
    </article>) : <Empty>لا توجد صلوات قادمة للتكليف في هذه الفترة.</Empty>)}
  </div>
}
export function ManagePrayers() {
  const [week, setWeek] = useState(() => firstOfWeek(dateKey()))
  const query = useSchedule(week)
  const now = useClock(query.data?.now, query.dataUpdatedAt)
  return <div className="stack"><Heading title="إدارة الصلوات" sub="عدّل الموعد، ألغِ الجماعة أو أعد برمجتها." />
    <div className="toolbar"><Button variant="outline" onClick={() => setWeek(moveDay(week, -7))}>السابق</Button>
      <Field label="بداية الفترة"><input type="date" value={week} onChange={e => { if (e.target.value) setWeek(e.target.value) }} /></Field>
      <Button variant="outline" onClick={() => setWeek(moveDay(week, 7))}>التالي</Button></div>
    {query.isPending && <Loading />}{query.isError && <Failure error={query.error} retry={() => void query.refetch()} />}
    {query.data && (query.data.sessions.length ? query.data.sessions.map(s => <article className="surface form-card" key={s.id}>
      <div className="prayer-head"><div><h2>صلاة {prayerLabel(s.prayer, s.prayer_date)}</h2><p>{dateLabel(s.prayer_date)} · {timeLabel(s.at)}</p></div>
        <PrayerStatus prayer={s} now={now} /></div><SessionControls prayer={s} now={now} rules={query.data!.rules} admin />
    </article>) : <Empty>لا توجد صلوات منشورة في هذه الفترة.</Empty>)}
  </div>
}
function WeekEditor({ week, initial, initialRevision, reload }: { week: string; initial: PrayerSession[]; initialRevision: number | null; reload: () => void }) {
  const [extras, setExtras] = useState(() => initial.some(s => extraPrayers.some(p => p === s.prayer)))
  const [entries, setEntries] = useState(() => weekFromSessions(week, initial, 0, extras))
  const order = extras ? allPrayers : prayers
  const [revision, setRevision] = useState(initialRevision)
  const [copy, setCopy] = useState(week)
  const [adjust, setAdjust] = useState(0)
  const [bulkPrayer, setBulkPrayer] = useState('all')
  const [preview, setPreview] = useState(false)
  const [view, setView] = useState<'grid' | 'table'>('grid')
  const [copyError, setCopyError] = useState<unknown>()
  const [copyBusy, setCopyBusy] = useState(false)
  const action = useAction<number>('jamaa_week_save')
  const settings = useResidenceQuery<ResidenceConfig>('jamaa_residence_settings')
  const config = settings.data
  const hasLocation = config?.latitude != null && config.longitude != null
  function fillCalculated() {
    if (!config || config.latitude == null || config.longitude == null) return
    const { latitude, longitude, adhan_adjust, iqama_offsets } = config
    setEntries(rows => fillWeek(rows, Number(latitude), Number(longitude), adhan_adjust, iqama_offsets))
    setCopyError(undefined)
  }
  const { residence_id } = useMembership()
  const dates = Array.from({ length: 7 }, (_, i) => moveDay(week, i))
  const filled = entries.filter(e => e.time)
  const valid = !entries.some(e => e.adhan && (!e.time || e.adhan > e.time))
  function change(index: number, field: 'time' | 'adhan', value: string) {
    setEntries(rows => rows.map((entry, i) => i === index ? { ...entry, [field]: value } : entry))
  }
  function toggleExtras(enabled: boolean) {
    setExtras(enabled)
    if (enabled) {
      setEntries(rows => makeWeek(week, true).map(entry =>
        rows.find(row => row.day === entry.day && row.prayer === entry.prayer) ?? entry))
    } else {
      setEntries(rows => rows.filter(row => prayers.some(p => p === row.prayer)))
      if (extraPrayers.some(p => p === bulkPrayer)) setBulkPrayer('all')
    }
  }
  function bulkShift() {
    const shift = (time: string) => {
      if (!time) return ''
      const [h, m] = time.split(':').map(Number)
      const next = h * 60 + m + adjust
      if (next < 0 || next >= 1440) throw new Error('INVALID_INPUT')
      return String(Math.floor(next / 60)).padStart(2, '0') + ':' + String(next % 60).padStart(2, '0')
    }
    try {
      const next = entries.map(e => bulkPrayer === 'all' || e.prayer === bulkPrayer ? { ...e, time: shift(e.time), adhan: shift(e.adhan) } : e)
      setEntries(next); setCopyError(undefined)
    } catch (error) { setCopyError(error) }
  }
  async function copyPrevious() {
    setCopyBusy(true); setCopyError(undefined)
    try {
      const data = await rpc<Schedule>('jamaa_schedule', { r: residence_id, from_day: moveDay(week, -7), to_day: moveDay(week, -1), drafts: true })
      if (!data.sessions.length) throw new Error('INVALID_SCHEDULE')
      setEntries(weekFromSessions(week, data.sessions, 7, extras))
    } catch (e) { setCopyError(e) } finally { setCopyBusy(false) }
  }
  function save(publish: boolean) {
    action.mutate({ first_day: week, entries: filled, publish, expected_revision: revision }, {
      onSuccess: current => { setRevision(current); setPreview(false) },
    })
  }
  function timeFields(item: WeekEntry, index: number) {
    return <div className="schedule-fields"><Field label="الإقامة">
      <input aria-label={'إقامة ' + prayerLabel(item.prayer, item.day) + ' ' + dateLabel(item.day)}
        type="time" value={item.time} onChange={e => change(index, 'time', e.target.value)} /></Field>
      <Field label="الأذان"><input aria-label={'أذان ' + prayerLabel(item.prayer, item.day) + ' ' + dateLabel(item.day)}
        type="time" value={item.adhan} onChange={e => change(index, 'adhan', e.target.value)} /></Field></div>
  }
  return <>
    <div className="surface form-card"><div className="actions"><Field label="نسخ مواقيت يوم"><select value={copy} onChange={e => setCopy(e.target.value)}>
      {dates.map(day => <option key={day} value={day}>{dateLabel(day)}</option>)}</select></Field>
      <Button variant="outline" onClick={() => setEntries(rows => rows.map(entry => {
        const source = rows.find(row => row.day === copy && row.prayer === entry.prayer)!
        return { ...entry, time: source.time, adhan: source.adhan }
      }))}>نسخ إلى كل الأيام</Button>
      <Button variant="outline" disabled={!hasLocation || copyBusy} onClick={fillCalculated}>ملء الأسبوع من المواقيت المحسوبة</Button>
      <Button variant="outline" disabled={copyBusy} onClick={() => void copyPrevious()}>نسخ الأسبوع السابق</Button>
      <Button variant="outline" onClick={() => { setEntries(makeWeek(week, extras)); setCopyError(undefined) }}>مسح الخانات</Button></div>
      {config && !hasLocation && <p className="subtle"><Link to="/admin/settings">أضف إحداثيات المصلى</Link></p>}
      {settings.isError && <Feedback error={settings.error} />}
      <p className="subtle">راجع المواقيت المحسوبة مع رزنامة وزارة الشؤون الدينية قبل النشر.</p>
      <div className="actions">
        <Field label="تغيير جماعي"><select value={bulkPrayer} onChange={e => setBulkPrayer(e.target.value)}><option value="all">كل الصلوات</option>
          {order.map(p => <option key={p} value={p}>{prayerNames[p]}</option>)}</select></Field>
        <Field label="الدقائق (+ أو −)"><input type="number" min={-180} max={180} value={adjust} onChange={e => setAdjust(Number(e.target.value))} /></Field>
        <Button variant="outline" disabled={!adjust || Math.abs(adjust) > 180} onClick={bulkShift}>تطبيق التغيير</Button></div>
      <label className="check"><input type="checkbox" checked={extras} disabled={copyBusy} onChange={e => toggleExtras(e.target.checked)} />
        برنامج رمضان: إظهار التراويح والقيام</label>
      <Feedback error={copyError} />
    </div>
    <div className="toolbar"><p className="subtle">اترك وقت الإقامة فارغًا للصلاة غير المبرمجة. الظهر يوم الجمعة يظهر للطلاب باسم صلاة الجمعة.</p>
      <Button variant="outline" onClick={() => setView(view === 'grid' ? 'table' : 'grid')}>{view === 'grid' ? 'عرض الجدول' : 'عرض الأيام'}</Button></div>
    {view === 'grid' ? dates.map(day => <section className="surface form-card" key={day}><h2>{dateLabel(day)}</h2><div className="schedule-grid">
      {entries.map((entry, i) => entry.day === day && <div className="schedule-cell" key={entry.prayer}><h3>{prayerLabel(entry.prayer, entry.day)}</h3>{timeFields(entry, i)}</div>)}
    </div></section>) :
      <div className="surface table-scroll" tabIndex={0} aria-label="جدول المواقيت"><table><thead><tr><th>اليوم</th>
        {order.map(p => <th key={p}>{prayerNames[p]}</th>)}</tr></thead><tbody>{dates.map(day => <tr key={day}>
          <th>{dateLabel(day)}</th>{entries.map((entry, i) => entry.day === day && <td key={entry.prayer}>{timeFields(entry, i)}</td>)}</tr>)}</tbody></table></div>}
    {!valid && <p className="feedback fail">وقت الأذان يلزم أن يسبق موعد الإقامة أو يساويه.</p>}
    <div className="actions"><Button variant="outline" onClick={() => save(false)} disabled={!valid || action.isPending}>حفظ المسودة</Button>
      <Button onClick={() => setPreview(true)} disabled={!valid || !filled.length || action.isPending}>معاينة ونشر</Button></div>
    <Feedback error={action.error} success={action.isSuccess ? 'تم حفظ البرنامج.' : undefined} />
    {action.error && typeof action.error === 'object' && 'message' in action.error && action.error.message === 'STALE_SCHEDULE' &&
      <Button variant="outline" onClick={reload}>تحميل آخر مسودة محفوظة</Button>}
    <Dialog title="معاينة البرنامج الأسبوعي" description={filled.length + ' صلاة مبرمجة. سيظهر البرنامج للطلاب بعد النشر.'}
      open={preview} onOpenChange={setPreview}>
      <div className="preview-list">{dates.map(day => <div key={day}><b>{dateLabel(day)}</b><p>{filled.filter(e => e.day === day)
        .map(e => prayerLabel(e.prayer, e.day) + ' ' + e.time + (e.adhan ? ' (الأذان ' + e.adhan + ')' : '')).join(' · ') || 'غير مبرمج'}</p></div>)}</div>
      <div className="actions"><Button disabled={action.isPending || !valid} onClick={() => save(true)}>نشر البرنامج</Button>
        <Button variant="outline" onClick={() => setPreview(false)}>رجوع</Button></div><Feedback error={action.error} />
    </Dialog>
  </>
}
export function WeeklyEditor() {
  const [week, setWeek] = useState(() => firstOfWeek(dateKey()))
  const [edition, setEdition] = useState(0)
  const query = useSchedule(week, moveDay(week, 6), true)
  return <div className="stack"><Heading title="البرنامج الأسبوعي" sub="أدخل مواقيت سبعة أيام بتوقيت الجزائر." action={<CalendarDays />} />
    <div className="toolbar"><Button variant="outline" onClick={() => setWeek(moveDay(week, -7))}>الأسبوع السابق</Button>
      <Field label="تاريخ بداية البرنامج"><input type="date" value={week} onChange={e => { if (e.target.value) setWeek(e.target.value) }} /></Field>
      <Button variant="outline" onClick={() => setWeek(moveDay(week, 7))}>الأسبوع التالي</Button></div>
    {query.isPending ? <Loading /> : query.isError ? <Failure error={query.error} retry={() => void query.refetch()} /> :
      query.data.published ? <div className="surface form-card"><h2>البرنامج منشور</h2><Link to="/admin/prayers" className={buttonClass()}>إدارة المواعيد المنشورة</Link></div> :
        <WeekEditor key={week + ':' + edition} week={week} initial={query.data.sessions} initialRevision={query.data.week_revision}
          reload={() => { void query.refetch().then(result => { if (result.isSuccess) setEdition(i => i + 1) }) }} />}
  </div>
}
