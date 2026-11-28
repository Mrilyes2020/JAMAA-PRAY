import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { afterEach, describe, expect, it } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { Landing } from './public'
import { Login } from './auth'

afterEach(cleanup)
describe('الواجهة العامة', () => {
  it('labels the example counts and links to registration', () => {
    render(<MemoryRouter><Landing /></MemoryRouter>)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('لنُقم الصلاة معًا')
    expect(screen.getByText('مثال توضيحي')).toBeVisible()
    expect(screen.getByRole('link', { name: 'انضم الآن' })).toHaveAttribute('href', '/register')
  })
  it('lets users reveal and hide their password', () => {
    render(<MemoryRouter><Login /></MemoryRouter>)
    const password = screen.getByLabelText('كلمة المرور', { exact: true })
    expect(password).toHaveAttribute('type', 'password')
    fireEvent.click(screen.getByRole('button', { name: 'إظهار كلمة المرور' }))
    expect(password).toHaveAttribute('type', 'text')
    fireEvent.click(screen.getByRole('button', { name: 'إخفاء كلمة المرور' }))
    expect(password).toHaveAttribute('type', 'password')
  })
})
