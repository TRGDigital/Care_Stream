import { PageHero } from './ui'
import { LegalPageV2, LEGAL_DOCS } from './legal-page-v2'

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000'

// Fetches a site_pages record (managed in the platform Pages tab) and renders its
// HTML body. Used for content pages such as the legal pages.
async function getPage(path: string): Promise<{ content?: string } | null> {
  try {
    const res = await fetch(`${API_URL}/public/site-pages?path=${encodeURIComponent(path)}`, {
      next: { revalidate: 60 },
    })
    if (res.ok) {
      const body = await res.json()
      return body?.data?.page ?? null
    }
  } catch {
    // fall through to the empty state
  }
  return null
}

// The live chat's browser storage, added to the end of the cookie policy held in the Pages tab.
const CHAT_STORAGE = '<h2>Live chat</h2><p>Only if you use the live chat on our public pages, one item is kept in your browser&rsquo;s storage, named hubyardz_chat_ followed by our chat ID, so you can carry on your conversation. It stays until you start a new chat or clear your browser data. Your messages are sent to us through HubYardz, our chat system, and may be answered by AI.</p>'

// Our own lead measurement, added to the end of the cookie and privacy pages held in the Pages tab.
const LEAD_COOKIE = '<h2>Lead measurement</h2><p>If you accept analytics, our own lead measurement tool (run by TRG Digital Ltd) stores a random visitor number (_attr_vid, as a cookie and in browser storage, for up to a year) with your choice (_attr_consent) and how you reached us (_attr_touch). It records the public pages you visit and the advert or website you came from. If you then send us a form with your email address, we link it to those visits, so we know which pages and adverts lead to enquiries. If you buy, the number goes to Stripe with the payment, so we can see which pages and adverts lead to sales. Turning analytics off removes the number and the visit notes.</p>'
const LEAD_PRIVACY = '<h2>Lead measurement</h2><p>If you accept analytics, our own lead measurement tool records the public pages you visit and the advert or website you came from against a random number, and links your email address to those visits if you send us a form. It tells us which pages and adverts lead to enquiries. If you buy, the number goes to Stripe with the payment and Stripe tells the tool it was paid, so we also see which lead to sales. Our lawful basis is your consent, which you can withdraw under Cookie settings. See the cookie policy.</p>'

export async function ContentPage({ path, title, v2 = false }: {
  path: string
  title: string
  /** Render the rebuilt theme design. Same stored body either way: the flag changes the
   *  design and nothing about the words. Opt-in with ?v2=1 until it is signed off. */
  v2?: boolean
}) {
  const page = await getPage(path)
  if (path === '/cookies' && page?.content) page.content += CHAT_STORAGE + LEAD_COOKIE
  if (path === '/privacy' && page?.content) page.content += LEAD_PRIVACY

  if (v2) {
    const doc = LEGAL_DOCS[path.replace(/^\//, '')]
    if (doc) return <LegalPageV2 doc={doc} content={page?.content ?? ''} />
  }

  // The PageHero already renders the single <h1>; demote any <h1> in the DB body
  // to <h2> so the page never has multiple H1 tags.
  const content = (page?.content ?? '').replace(/<(\/?)h1(\s|>)/gi, '<$1h2$2')

  return (
    <>
      <PageHero label="Legal" title={title} />
      <section className="bg-white py-16">
        <div className="mx-auto max-w-3xl px-6">
          {content ? (
            <div
              className="prose prose-neutral max-w-none prose-headings:text-neutral-dark prose-a:text-teal"
              dangerouslySetInnerHTML={{ __html: content }}
            />
          ) : (
            <p className="text-neutral-mid">This page is being updated. Please check back soon.</p>
          )}
        </div>
      </section>
    </>
  )
}
