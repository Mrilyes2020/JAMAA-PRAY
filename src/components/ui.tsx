import * as DialogPrimitive from '@radix-ui/react-dialog'
import { cva, type VariantProps } from 'class-variance-authority'
import { clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'
import { X } from 'lucide-react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { errorText } from '../lib/backend'

export function cn(...values: Parameters<typeof clsx>) { return twMerge(clsx(...values)) }
const button = cva('btn', { variants: { variant: {
  solid: 'btn-solid', outline: 'btn-outline', ghost: 'btn-ghost', danger: 'btn-danger',
} }, defaultVariants: { variant: 'solid' } })
export function buttonClass(variant: 'solid' | 'outline' | 'ghost' | 'danger' = 'solid', extra?: string) {
  return cn(button({ variant }), extra)
}
export function Button({ variant, className, type = 'button', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof button>) {
  return <button type={type} className={cn(button({ variant }), className)} {...props} />
}
export function Dialog({ open, onOpenChange, title, description, children }: {
  open: boolean; onOpenChange: (open: boolean) => void; title: string; description: string; children: ReactNode;
}) {
  return <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="dialog-overlay" />
      <DialogPrimitive.Content className="dialog-panel" dir="rtl">
        <DialogPrimitive.Title>{title}</DialogPrimitive.Title>
        <DialogPrimitive.Description>{description}</DialogPrimitive.Description>
        <DialogPrimitive.Close className="icon-button dialog-close" aria-label="إغلاق"><X size={21} /></DialogPrimitive.Close>
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  </DialogPrimitive.Root>
}
export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty" role="status">{children}</div>
}
export function Loading() {
  return <div className="skeletons" role="status" aria-label="جارٍ التحميل"><span /><span /><span /></div>
}
export function Failure({ error, retry }: { error: unknown; retry?: () => void }) {
  return <div role="alert" className="feedback fail">{errorText(error)} {retry && <Button variant="outline" onClick={retry}>إعادة المحاولة</Button>}</div>
}
export function Feedback({ error, success }: { error?: unknown; success?: string }) {
  return error ? <Failure error={error} /> : success ? <p role="status" className="feedback success">{success}</p> : null
}
export function Heading({ title, sub, action }: { title: string; sub?: string; action?: ReactNode }) {
  return <header className="section-heading"><div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>{action}</header>
}
