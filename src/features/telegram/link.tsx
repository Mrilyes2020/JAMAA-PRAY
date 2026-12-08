import { Send } from 'lucide-react'
import { useAction, useResidenceQuery } from '../../app/coordination'
import { Button, Feedback, buttonClass } from '../../components/ui'
import { Field } from '../../pages/auth'

const bot = (import.meta.env.VITE_TELEGRAM_BOT as string | undefined)?.replace(/^@/, '')

/** ربط حساب المشرف أو المدير ببوت تلغرام. يظهر للطاقم فقط. */
export function TelegramLink() {
  const status = useResidenceQuery<{ linked: boolean }>('jamaa_telegram_status')
  const issue = useAction<string>('jamaa_telegram_code')
  const unlink = useAction('jamaa_telegram_unlink')
  return <div className="surface form-card"><h2><Send size={20} /> بوت تلغرام للإدارة</h2>
    <p>تحكّم من تلغرام في الجماعة المباشرة، والبرنامج الأسبوعي، والإعلانات، والحسابات، بنفس صلاحياتك في التطبيق.</p>
    {status.data?.linked ? <>
      <p className="feedback success">حسابك مربوط ببوت تلغرام.</p>
      <div className="actions">
        <Button variant="outline" disabled={issue.isPending} onClick={() => issue.mutate({})}>ربط حساب تلغرام آخر</Button>
        <Button variant="danger" disabled={unlink.isPending} onClick={() => { issue.reset(); unlink.mutate({}) }}>فك الربط</Button>
      </div>
    </> : <Button disabled={issue.isPending || status.isPending} onClick={() => issue.mutate({})}>إنشاء رمز الربط</Button>}
    {issue.data && <>
      {bot && <a className={buttonClass()} href={`https://t.me/${bot}?start=${issue.data}`} target="_blank" rel="noreferrer">
        <Send size={18} /> فتح البوت وربط الحساب</a>}
      <Field label="أو أرسل هذا الأمر إلى البوت (صالح 10 دقائق)">
        <input readOnly dir="ltr" value={'/start ' + issue.data} onFocus={e => e.target.select()} /></Field>
    </>}
    <Feedback error={issue.error || unlink.error} success={unlink.isSuccess ? 'تم فك الربط.' : undefined} />
  </div>
}
