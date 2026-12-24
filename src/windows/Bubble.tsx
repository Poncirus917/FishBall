import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'
import type { BubblePayload } from '../types'

export default function Bubble() {
  const [job, setJob] = useState<BubblePayload | null>(null)
  const [closing, setClosing] = useState(false)

  useEffect(() => {
    return api.onBubble((p) => {
      setJob(p)
      setClosing(false)
    })
  }, [])

  useEffect(() => {
    if (!job) return
    if (job.soundEnabled === false) return
    const src = job.sound === 'logout' ? './sounds/logout.mp3' : './sounds/linkshell.mp3'
    const audio = new Audio(src)
    audio.volume = 0.55
    audio.play().catch(() => {})
    return () => {
      audio.pause()
    }
  }, [job])

  if (!job) return <div className="bubble-holder" />

  const dismiss = () => {
    setClosing(true)
    setTimeout(() => api.dismissBubble(), 180)
  }

  return (
    <div className="bubble-holder">
      <div
        className={[
          'bubble',
          job.kind === 'sleep' ? 'bubble--sleep' : '',
          closing ? 'bubble--out' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        onClick={dismiss}
      >
        <div className="bubble__icon">{job.icon}</div>
        <div className="bubble__text">
          <div className="bubble__title">{job.title}</div>
          <div className="bubble__body">{job.body}</div>
        </div>
        <span className="bubble__tail" />
      </div>
    </div>
  )
}
