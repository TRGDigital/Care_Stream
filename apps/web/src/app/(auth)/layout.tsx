import Link from 'next/link'
import { AuthRightPanel } from './AuthRightPanel'
import './auth-theme.css'

// Sign in, create account and the pages around them, in the theme's design. No site header or
// footer, so nothing pulls a visitor away from finishing the form.
// The image alt-text map comes from the root layout's provider; a second one here would send the whole map in the page again.
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div className="csauth">
        <main className="lg">
          <section className="lgform">
            <div className="lgform-in">
              <Link className="lglogo" href="/">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="cslogo" src="/logo-color.svg" alt="CareStream" width={177} height={46} />
              </Link>
              {children}
            </div>
          </section>
          <AuthRightPanel />
        </main>
      </div>
    </>
  )
}
