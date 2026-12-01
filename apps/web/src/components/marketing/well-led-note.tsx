import './well-led-note.css'
import Link from 'next/link'
import { HUB_PATH } from '@/lib/well-led'

/** One sentence that links the first "CQC Well-led" in `text` to the Well-led overview. Used under a page's intro so the hub
 *  gets a natural internal link. Wording rule: evidence FOR Well-led, never a rating promise. No dashes. */
export function WellLedNote({ text, className = '', from }: { text: string; className?: string; from: string }) {
  const key = 'CQC Well-led'
  const i = text.indexOf(key)
  const href = `${HUB_PATH}?from=${from}`
  if (i < 0) return <p className={className}>{text}</p>
  return (
    <p className={className}>
      {text.slice(0, i)}
      <Link href={href} className="font-semibold underline underline-offset-2">{key}</Link>
      {text.slice(i + key.length)}
    </p>
  )
}

/** The same sentence as a quiet light band, for the rebuilt pages (their hero text is stored copy, so this sits right under the hero). */
export function WellLedBand({ text, from }: { text: string; from: string }) {
  return (
    <div className="wlband">
      <WellLedNote text={text} from={from} className="wlband-p" />
    </div>
  )
}
