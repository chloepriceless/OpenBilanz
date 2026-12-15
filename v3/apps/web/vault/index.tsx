import { Registration } from './signup.tsx'
import { useState, useEffect, type ComponentType } from 'react'
import { Button } from '../../../packages/ui/index.tsx'
import { LoginForm, type Ready } from './login.tsx'
import { Admin } from './admin.tsx'
import { Hub } from './hub.tsx'
import { RetryLater, type Opened } from './client.ts'
import './vault.css'
export default function Encrypted({
  App,
  localOnly,
}: {
  App: ComponentType<{ vault?: Opened }>
  localOnly: boolean
}) {
  const [ready, set] = useState<Ready>()
  const [opened, open] = useState<Opened>()
  const [starting, start] = useState(true)
  function lock() {
    set(undefined)
    open(undefined)
    if (ready && !ready.vault?.local) void ready.login.call('logout').catch(() => {})
    location.reload()
  }
  useEffect(() => {
    if (!ready) return
    let last = Date.now(),
      alive = true,
      failed = false
    function active() {
      if (Date.now() - last >= 600000) lock()
      else last = Date.now()
    }
    const events = ['pointerdown', 'keydown', 'touchstart']
    events.forEach((e) => window.addEventListener(e, active))
    const timer = setInterval(async () => {
      if (Date.now() - last >= 600000) {
        lock()
        return
      }
      if (!ready.vault?.local)
        try {
          const beat = await ready.login.call<{ seq?: number; pending?: number }>('heartbeat', {
            box: opened?.actor.tenant,
          })
          failed = false
          if (alive && opened?.intake)
            window.dispatchEvent(new CustomEvent('ob-inbox', { detail: beat.pending ?? 0 }))
          if (alive && opened && beat.seq !== undefined && beat.seq > opened.sequence())
            window.dispatchEvent(new Event('ob-vault-changed'))
        } catch (e) {
          if (
            !failed &&
            (e instanceof RetryLater ||
              e instanceof TypeError ||
              (e instanceof DOMException && e.name === 'TimeoutError'))
          )
            failed = true
          else if (alive) lock()
        }
    }, 15000)
    const hide = () => {
      if (document.visibilityState === 'visible' && Date.now() - last >= 600000) lock()
    }
    document.addEventListener('visibilitychange', hide)
    const page = (e: PageTransitionEvent) => {
      if (e.persisted) lock()
    }
    window.addEventListener('pageshow', page)
    return () => {
      alive = false
      clearInterval(timer)
      events.forEach((e) => window.removeEventListener(e, active))
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pageshow', page)
    }
  }, [ready, opened])
  if (document.querySelector('meta[name="ob-vault"][content="signup"]')) return <Registration />
  if (opened) return <App vault={opened} />
  return (
    <div className="vk">
      <div className="vk-top">
        <div>
          <img src="./icon-192.png" alt="" />
          OpenBilanz
        </div>
        {ready && <Button onClick={lock}>Sperren</Button>}
      </div>
      {!ready ? (
        <LoginForm enter={set} localOnly={localOnly} />
      ) : ready.vault ? (
        <Hub
          vault={ready.vault}
          login={ready.login}
          direct={starting}
          open={(workspace) => {
            start(false)
            open(workspace)
          }}
          lock={lock}
        />
      ) : (
        <Admin login={ready.login} lock={lock} />
      )}
    </div>
  )
}
