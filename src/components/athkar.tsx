import { useEffect, useState } from 'react'
import { athkarFor, type Thikr } from '../lib/athkar'
import { Button } from './ui'

function ThikrCard({ thikr }: { thikr: Thikr }) {
  const [count, setCount] = useState(0)
  return <article className="surface form-card">
    <p>{thikr.text} <strong>× {thikr.count}</strong></p>
    <small className="subtle">{thikr.source}</small>
    {thikr.count > 1 && <div className="actions">
      <Button variant="outline" disabled={count >= thikr.count} onClick={() => setCount(value => Math.min(value + 1, thikr.count))}>
        {count >= thikr.count ? '✓ اكتمل الذكر' : 'تم الترديد (' + count + ' / ' + thikr.count + ')'}
      </Button>
    </div>}
  </article>
}

export function AthkarList({ prayer }: { prayer?: string }) {
  return <div className="stack">{athkarFor(prayer).map(thikr => <ThikrCard key={thikr.text} thikr={thikr} />)}</div>
}

export function AthkarRotator({ prayer }: { prayer: string }) {
  const list = athkarFor(prayer)
  const [step, setStep] = useState(0)
  const thikr = list[step % list.length]
  useEffect(() => {
    const timer = window.setInterval(() => setStep(value => value + 1), 12_000)
    return () => window.clearInterval(timer)
  }, [])
  return <article className="surface form-card athkar-rotator">
    <p>{thikr.text} <strong>× {thikr.count}</strong></p>
    <small className="subtle">{thikr.source}</small>
  </article>
}
