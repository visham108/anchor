import { useCallback, useEffect, useState } from 'react'
import { canNotify, isListed, readReminder, remindHere, sendTest, setReminder, stopHere, type Reminder } from '../lib/reminders'
import { supabase } from '../lib/supabase'
import { useSession } from '../state/session'
import { useToast } from '../state/toasts'
import { Block, Field } from './settingsParts'

const HOURS = Array.from({ length: 24 }, (_, h) => h)
const clock = (h: number) => `${String(h).padStart(2, '0')}:00`

const WHY_NOT = {
  blocked: 'Notifications from Anchor are blocked in this browser. Allow them in the browser’s settings for this site, then come back.',
  'home-screen': 'On an iPhone or iPad, add Anchor to your Home Screen first (Share, then Add to Home Screen) and turn this on from there.',
  no: 'This browser cannot receive notifications.',
} as const

/** A notification once a day while past days are not marked as entered. */
export function Reminders() {
  const { session, available } = useSession()
  const toast = useToast()
  const userId = session.status === 'in' ? session.userId : null
  const [held, setHeld] = useState<Reminder | null | undefined>(null)
  const [here, setHere] = useState(false)
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')

  const read = useCallback(async () => {
    if (!supabase || !userId) return
    try {
      const r = await readReminder(supabase)
      setHeld(r)
      setHere(r ? await isListed(supabase) : false)
      setReady(true)
    } catch {
      setProblem('Your reminder could not be read just now.')
    }
  }, [userId])
  useEffect(() => { void read() }, [read])

  const client = supabase
  if (!available || !client || held === undefined) return null
  const note = 'Once a day, Anchor looks back for past days you have not marked as entered. If there are any, it sends one notification that says how many and when. If every day is marked, it says nothing.'
  if (!userId) {
    return (
      <Block title="Reminders" note={note}>
        <p className="cap">Sign in above first. The look back runs on your account, so it works with Anchor closed.</p>
      </Block>
    )
  }

  async function attempt(run: () => Promise<string | null | void>, said: string) {
    setBusy(true)
    setProblem('')
    try {
      const refused = await run()
      if (refused) setProblem(refused)
      else toast.show(said)
    } catch {
      setProblem('That did not go through. Try again.')
    } finally {
      setBusy(false)
      await read()
    }
  }

  const can = canNotify()
  return (
    <Block title="Reminders" note={note}>
      {can !== 'yes' && <p className="cap">{WHY_NOT[can]}</p>}
      {ready && (
        <>
          {can === 'yes' && (
            <div className="row">
              {here ? (
                <>
                  <button type="button" disabled={busy} onClick={() => void attempt(async () => (await sendTest(client)) ? null : 'One was sent a moment ago. Wait a minute and try again.', 'A test is on its way')}>Send a test</button>
                  <button type="button" className="ghost" disabled={busy} onClick={() => void attempt(() => stopHere(client), 'Off on this device')}>Turn off on this device</button>
                </>
              ) : (
                <button type="button" className="go" disabled={busy} onClick={() => void attempt(() => remindHere(client), 'Reminders are on')}>Remind me on this device</button>
              )}
            </div>
          )}
          {held && here && (
            <Field label="Sent at" note="By the clock where you are, within a quarter of an hour.">
              <select value={held.hour} aria-label="The hour reminders are sent" disabled={busy} onChange={(e) => { const hour = Number(e.target.value); void attempt(() => setReminder(client, { hour }), `Sent at ${clock(hour)}`) }}>
                {HOURS.map((h) => <option key={h} value={h}>{clock(h)}</option>)}
              </select>
            </Field>
          )}
        </>
      )}
      {problem && <p className="warn" role="alert">{problem}</p>}
    </Block>
  )
}
