'use client'
import { useEffect, useRef } from 'react'

/** What a visitor sees once a message has gone: it arrived, where the reply will go, and what happens next.
 *  Every TRG site uses this same message. Only the colours and the three links differ. */
const NEXT: [string, string][] = [
  ['We read your message.', 'A person reads every one.'],
  ['We reply by email within one business day.', 'It comes to the address you gave us.'],
  ['Anything to add?', 'Just answer that email.'],
]
const LINKS: [string, string][] = [
  ['/training', 'See our training courses'],
  ['/policies', 'Look at care policies'],
  ['/blog', 'Read the blog'],
]

export function ThankYou({ name, email, onAgain }: { name: string; email: string; onAgain?: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const first = (name || '').trim().split(/\s+/)[0]
  // The button pressed was at the foot of the form, so bring the answer into view and read it out.
  useEffect(() => { box.current?.focus({ preventScroll: true }); box.current?.scrollIntoView({ block: 'nearest' }) }, [])
  const ink = { color: '#1A1530' }
  const soft = { color: '#5E4D70' }
  const rule = { borderTop: '1px solid #E9E0F0', marginTop: 24, paddingTop: 24 }
  return (
    <div ref={box} role="status" tabIndex={-1} style={{ textAlign: 'left', outline: 'none', scrollMarginTop: 112, minWidth: 0 }}>
      <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 60, height: 60, borderRadius: '50%', background: '#9B52B5', color: '#fff' }}>
        <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
      </span>
      <p style={{ ...ink, margin: '18px 0 0', fontFamily: 'inherit', fontSize: 'clamp(1.5rem, 2.6vw, 2.1rem)', fontWeight: 700, lineHeight: 1.15, letterSpacing: '-0.02em', textWrap: 'balance' }}>
        Thank you{first ? `, ${first}` : ''}. Your message is with us.
      </p>
      {email && <p style={{ ...soft, margin: '10px 0 0', fontSize: '1.05rem', lineHeight: 1.55, overflowWrap: 'anywhere' }}>We will reply to <strong style={ink}>{email}</strong>.</p>}
      <ol style={{ ...rule, listStyle: 'none', marginBottom: 0, marginLeft: 0, marginRight: 0, paddingLeft: 0, paddingRight: 0, paddingBottom: 0, display: 'grid', gap: 14 }}>
        {NEXT.map(([t, d], i) => (
          <li key={t} style={{ display: 'flex', gap: 14, margin: 0, padding: 0, alignItems: 'flex-start' }}>
            <span aria-hidden="true" style={{ display: 'flex', flex: 'none', alignItems: 'center', justifyContent: 'center', width: 30, height: 30, borderRadius: '50%', background: '#F5EEFA', color: '#7A3D9A', fontSize: 14, fontWeight: 700 }}>{i + 1}</span>
            <span style={{ ...soft, fontSize: '1rem', lineHeight: 1.5, paddingTop: 3 }}><strong style={ink}>{t}</strong> {d}</span>
          </li>
        ))}
      </ol>
      <div style={rule}>
        <p style={{ ...ink, margin: 0, fontSize: '1rem', fontWeight: 700 }}>While you wait</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 20, rowGap: 12, marginTop: 12 }}>
          {LINKS.map(([href, label], i) => (
            <a key={href} href={href} style={i === 0
              ? { background: '#9B52B5', color: '#fff', borderRadius: 999, padding: '11px 20px', fontWeight: 700, fontSize: '.95rem', textDecoration: 'none' }
              : { ...ink, fontWeight: 600, fontSize: '.95rem', textDecoration: 'underline', textUnderlineOffset: 3 }}>{label}</a>
          ))}
        </div>
      </div>
      {onAgain && <button type="button" onClick={onAgain} style={{ ...soft, background: 'none', border: 0, padding: 0, marginTop: 22, cursor: 'pointer', font: 'inherit', fontSize: '.9rem', textDecoration: 'underline', textUnderlineOffset: 3 }}>Send another message</button>}
    </div>
  )
}
