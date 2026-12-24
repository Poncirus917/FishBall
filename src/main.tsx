import { createRoot } from 'react-dom/client'
import './styles.css'
import Ball from './windows/Ball'
import Bubble from './windows/Bubble'
import NoteWindow from './windows/NoteWindow'
import Panel from './windows/panel/Panel'

const params = new URLSearchParams(location.search)
const win = params.get('win') || 'panel'
const noteId = params.get('id') || ''

document.documentElement.dataset.win = win

const view =
  win === 'ball' ? (
    <Ball />
  ) : win === 'note' ? (
    <NoteWindow id={noteId} />
  ) : win === 'bubble' ? (
    <Bubble />
  ) : (
    <Panel />
  )

createRoot(document.getElementById('root')!).render(view)
