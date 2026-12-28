import { useEffect, useState } from 'react'
import { AllowSwitches } from '../components/AllowSwitches'
import { Mark } from '../components/ui'
import { FIRST_ALLOWED, allowApp, allowedOf, disconnect, dropStrayGrants, listApps, type Allowed } from '../lib/connectedApps'
import { forgetConnectRequest, plainName, returnsTo, safeReturn } from '../lib/connect'
import { supabase } from '../lib/supabase'
import { usePageTitle } from '../lib/title'
import { useSession } from '../state/session'

interface Asking {
  clientId: string
  name: string
  to: string
  known: boolean
}

/**
 * The page an AI app sends you to: who is asking, where you go next, and what
 * it may do. Nothing is allowed until the button is pressed.
 */
export function Connect({ id, onClose }: { id: string; onClose: () => void }) {
  usePageTitle('Connect an app')
  const { session, signIn } = useSession()
  const [asking, setAsking] = useState<Asking | null>(null)
  const [allowed, setAllowed] = useState<Allowed>(FIRST_ALLOWED)
  const [problem, setProblem] = useState('')
  const [over, setOver] = useState(false)
  const [busy, setBusy] = useState(false)
  const userId = session.status === 'in' ? session.userId : null

  function goBack(url: string) {
    forgetConnectRequest()
    if (safeReturn(url)) window.location.assign(url)
    else setProblem('The app gave an address Anchor will not open. Nothing more was done.')
  }

  useEffect(() => {
    const client = supabase
    if (!client || !userId) return
    let live = true
    void (async () => {
      try {
        await dropStrayGrants(client).catch(() => undefined)
        const { data, error } = await client.auth.oauth.getAuthorizationDetails(id)
        if (!live) return
        if (error || !data) {
          setOver(true)
          return
        }
        // Already let in, and still on the list: straight back to the app.
        if (!('authorization_id' in data)) return goBack(data.redirect_url)
        const held = (await listApps(client))?.find((a) => a.client_id === data.client.id)
        if (!live) return
        if (held) setAllowed(allowedOf(held))
        setAsking({ clientId: data.client.id, name: plainName(data.client.name), to: returnsTo(data.redirect_uri), known: held != null })
      } catch {
        if (live) setProblem('Your account could not be reached. Check the connection and open this page again.')
      }
    })()
    return () => { live = false }
  }, [id, userId])

  async function answer(yes: boolean) {
    const client = supabase
    if (!client || !asking) return
    setBusy(true)
    setProblem('')
    try {
      // What it may do is kept first, so there is no moment when it is in
      // with nothing said about it.
      const fresh = yes && (await allowApp(client, { client_id: asking.clientId, name: asking.name }, allowed))
      const { data, error } = yes
        ? await client.auth.oauth.approveAuthorization(id, { skipBrowserRedirect: true })
        : await client.auth.oauth.denyAuthorization(id, { skipBrowserRedirect: true })
      if (error || !data) {
        if (fresh) {
          const made = (await listApps(client))?.find((a) => a.client_id === asking.clientId)
          if (made) await disconnect(client, made)
        }
        setOver(true)
        return
      }
      goBack(data.redirect_url)
    } catch {
      setProblem('That did not go through. Nothing was allowed; try again.')
    } finally {
      setBusy(false)
    }
  }

  function close() {
    forgetConnectRequest()
    onClose()
  }

  const nothing = !allowed.see_figures && !allowed.read_journal

  return (
    <div className="app">
      <main className="main">
        <div className="connect card2">
          <Mark size={40} />
          {over ? (
            <>
              <h1>This request has run out</h1>
              <p>Requests last a few minutes. Go back to the app and connect Anchor again.</p>
              <div className="row"><button type="button" className="go" onClick={close}>Open Anchor</button></div>
            </>
          ) : session.status !== 'in' ? (
            <>
              <h1>An app wants to use your Anchor</h1>
              <p>Sign in first. You will see which app it is and choose what it may do before anything is shared.</p>
              <div className="row">
                <button type="button" className="go" onClick={() => void signIn().then((e) => e && setProblem(e))}>Sign in with Google</button>
                <button type="button" className="ghost" onClick={close}>Not now</button>
              </div>
            </>
          ) : asking ? (
            <>
              <h1>Let “{asking.name}” use your Anchor?</h1>
              <p>
                That is the name it gives itself. When you answer, you go back to <b>{asking.to}</b>. Allow
                it only if you know that address and started this there yourself.
              </p>
              <AllowSwitches value={allowed} onChange={setAllowed} />
              <p className="cap">
                It can’t delete a note or a past day’s whole log, and what it changes can be put back for 30 days. What an app reads goes to the company that runs it, under that company’s terms. You are signed
                in as {session.email}, and can change this or disconnect it any time in Settings, under AI apps.
              </p>
              <div className="row">
                <button type="button" className="go" disabled={busy || nothing} onClick={() => void answer(true)}>
                  {asking.known ? 'Keep it connected' : 'Allow'}
                </button>
                <button type="button" className="ghost" disabled={busy} onClick={() => void answer(false)}>Don’t allow</button>
              </div>
              {nothing && <p className="cap">Turn on at least one, or don’t allow it.</p>}
            </>
          ) : (
            <p role="status">{problem ? '' : 'Finding out which app is asking…'}</p>
          )}
          {problem && <p className="warn" role="alert">{problem}</p>}
        </div>
      </main>
    </div>
  )
}
