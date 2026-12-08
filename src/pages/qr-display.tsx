import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Download, Printer, QrCode } from 'lucide-react'
import QRCode from 'qrcode'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { useAction, useClock, useResidenceQuery, useSchedule } from '../app/coordination'
import { useMembership } from '../app/session'
import { AthkarRotator } from '../components/athkar'
import { Button, Empty, Failure, Feedback, Heading, Loading, buttonClass } from '../components/ui'
import { rpc, supabase } from '../lib/backend'
import { countdown, dateKey, dateLabel, dateTimeInput, extraPrayers, localDateTime, moveDay, nextPrayer, prayerLabel, prayers,
  stateNames, timeLabel, type PrayerSession } from '../lib/prayers'
import { Field } from './auth'

function QrPanel({ url, purpose }: { url: string; purpose: string }) {
  const [stamp, setStamp] = useState<{ svg: string; png: string }>()
  const [error, setError] = useState<unknown>()
  useEffect(() => {
    let active = true
    const options = { margin: 3, width: 512, errorCorrectionLevel: 'M' as const }
    void Promise.all([QRCode.toString(url, { ...options, type: 'svg' }), QRCode.toDataURL(url, options)])
      .then(([svg, png]) => { if (active) setStamp({ svg: 'data:image/svg+xml,' + encodeURIComponent(svg), png }) })
      .catch(e => { if (active) setError(e) })
    return () => { active = false }
  }, [url])
  return <article className="surface form-card qr-card"><h2>{purpose}</h2>
    {stamp ? <img src={stamp.png} alt={'رمز QR · ' + purpose} width="190" height="190" /> : error ? <Failure error={error} /> : <Loading />}
    <b>لنُقم الصلاة معًا</b><p>اعرف المواقيت وأكد حضورك.</p>
    <div className="actions no-print">{stamp && <>
      <a className={buttonClass('outline')} download="jamaa-qr.png" href={stamp.png}><Download size={18} /> PNG</a>
      <a className={buttonClass('outline')} download="jamaa-qr.svg" href={stamp.svg}><Download size={18} /> SVG</a>
    </>}</div></article>
}
type Invite = { id: string; expires_at: string; max_uses: number | null; uses: number; revoked: boolean }
export function QrAdmin() {
  const { slug } = useMembership()
  const query = useResidenceQuery<Invite[]>('jamaa_invites')
  const issue = useAction<string>('jamaa_issue_invite')
  const revoke = useAction('jamaa_invites')
  return <div className="stack qr-page"><Heading title="رموز QR والدعوات" action={<Button variant="outline" onClick={() => window.print()}><Printer size={20} /> طباعة الملصق</Button>} />
    <div className="qr-poster"><div className="print-banner"><img src="/icons/logo.svg" width="50" height="50" alt="" /> جماعة | لنُقم الصلاة معًا</div>
      <div className="two-columns"><QrPanel key={slug} url={new URL('/register?residence=' + slug, location.origin).href} purpose="امسح الرمز وانضم إلى جماعة المصلى" />
        <QrPanel url={new URL('/app/current', location.origin).href} purpose="امسح الرمز للوصول إلى الجماعة الحالية" /></div></div>
    <form className="surface form-card no-print" onSubmit={event => {
      event.preventDefault()
      const data = new FormData(event.currentTarget)
      issue.mutate({ until_at: localDateTime(String(data.get('until'))), allowed: data.get('max') ? Number(data.get('max')) : null })
    }}><h2><QrCode size={20} /> إصدار رمز الانضمام</h2>
      <div className="two-columns"><Field label="انتهاء الصلاحية (بتوقيت الجزائر)"><input name="until" type="datetime-local" required
        defaultValue={dateTimeInput(new Date(Date.now() + 7 * 86400000).toISOString())} /></Field>
        <Field label="الحد الأقصى للاستخدامات (اختياري)"><input name="max" type="number" min={1} max={10000} defaultValue={20} /></Field></div>
      <Button type="submit" disabled={issue.isPending}>إصدار الرمز</Button><Feedback error={issue.error} />
      {issue.data && <Field label="انسخ الرمز الآن وشاركه مع المعنيين"><input readOnly dir="ltr" value={issue.data} onFocus={e => e.target.select()} /></Field>}
    </form>
    <div className="stack no-print">{query.isPending && <Loading />}{query.isError && <Failure error={query.error} retry={() => void query.refetch()} />}
      <Feedback error={revoke.error} success={revoke.isSuccess ? 'تم إبطال رمز الدعوة.' : undefined} />
      {query.data?.length === 0 && <Empty>لا توجد رموز دعوة.</Empty>}
      {query.data?.map(invite => <article key={invite.id} className="surface form-card"><div className="prayer-head"><div>
        <h2>{invite.uses}{invite.max_uses !== null ? ' من ' + invite.max_uses : ''} استخدامات</h2><p>انتهاء الصلاحية · {dateLabel(invite.expires_at)} · {timeLabel(invite.expires_at)}</p>
      </div><span className="status">{invite.revoked ? 'ملغى' : Date.parse(invite.expires_at) < Date.now() ? 'منتهي' : 'متاح'}</span></div>
      {!invite.revoked && <Button variant="danger" disabled={revoke.isPending} onClick={() => revoke.mutate({ revoke_id: invite.id })}>إبطال الرمز</Button>}</article>)}
    </div>
  </div>
}
export function CurrentPrayer() {
  const today = dateKey()
  const query = useSchedule(moveDay(today, -1), moveDay(today, 6))
  const now = useClock(query.data?.now, query.dataUpdatedAt)
  if (query.isPending) return <Loading />
  if (query.isError) return <Failure error={query.error} retry={() => void query.refetch()} />
  const next = nextPrayer(query.data.sessions, now, query.data.rules)
  return next ? <Navigate to={'/app/prayer/' + next.id} replace /> : <Empty>لا توجد جماعة حالية في المصلى.</Empty>
}
type DisplayData = { room: string; now: string; sessions: Pick<PrayerSession, 'id' | 'prayer' | 'at' | 'state'>[];
  announcements: { id: string; title: string; content: string }[] }
export function DisplayPage() {
  const [params] = useSearchParams()
  const slug = params.get('residence') || ''
  const query = useQuery({ queryKey: ['display', slug], queryFn: () => rpc<DisplayData | null>('jamaa_display', { residence_slug: slug }),
    enabled: !!supabase && !!slug, refetchInterval: 20_000 })
  const now = useClock(query.data?.now, query.dataUpdatedAt)
  const day = dateKey(now)
  const sessions = query.data?.sessions ?? []
  const done = sessions.filter(s => s.state === 'COMPLETED' && now - Date.parse(s.at) < 45 * 60_000).at(-1)
  const next = sessions.find(s => s.state === 'STARTED') ??
    sessions.find(s => ['SCHEDULED', 'GATHERING'].includes(s.state))
  const order = [...prayers, ...extraPrayers.filter(p => sessions.some(s => s.prayer === p))]
  return <main className="display-page" data-theme="dark"><div className="wrap section stack">
    <Heading title={query.data?.room || 'شاشة المصلى'} sub={dateLabel(day)}
      action={<strong dir="ltr" className="display-clock">{timeLabel(now)}</strong>} />
    {query.isError && <Failure error={query.error} retry={() => void query.refetch()} />}
    {query.isLoading && <Loading />}
    {!query.isLoading && !query.data && <Empty>شاشة المصلى غير متاحة.</Empty>}
    {query.data && <>
      {done && <AthkarRotator key={done.id} prayer={done.prayer} />}
      {next ? <article className="surface form-card display-next"><p>الصلاة القادمة أو الجارية</p><h2>صلاة {prayerLabel(next.prayer, day)}</h2>
        <strong dir="ltr">{timeLabel(next.at)}</strong><p>{next.state === 'STARTED' ? stateNames.STARTED : countdown(next.at, now)}</p></article> :
        <Empty>لا توجد جماعة قادمة اليوم.</Empty>}
      <div className="stats-grid">{order.map(prayer => {
        const found = sessions.find(s => s.prayer === prayer)
        return <div className="surface stat" key={prayer}><span>{prayerLabel(prayer, day)}</span>
          <strong>{found ? timeLabel(found.at) : '—'}</strong><small>{found ? stateNames[found.state] : 'غير مبرمجة'}</small></div>
      })}</div>
      {query.data.announcements.map(a => <article className="surface form-card" key={a.id}><h2>{a.title}</h2><p className="preserve-space">{a.content}</p></article>)}
    </>}
    <Link className={buttonClass('ghost')} to="/">جماعة</Link>
  </div></main>
}
