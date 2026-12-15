import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faDownload, faTimes } from '@fortawesome/free-solid-svg-icons'
import { getInstallGuide, getInstallSnapshot, promptInstall, subscribeInstall } from '../../utils/installApp'
import './InstallAppButton.css'

const InstallGuide = ({ onClose }) => {
  const guide = getInstallGuide()
  const closeRef = useRef(null)

  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (event) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return createPortal(
    <div className="install-guide" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div className="install-guide__card" role="dialog" aria-modal="true" aria-labelledby="install-guide-title">
        <button ref={closeRef} type="button" className="install-guide__close" onClick={onClose} aria-label="Fechar">
          <FontAwesomeIcon icon={faTimes} />
        </button>
        <img src="/icons/icon-192.png" alt="" className="install-guide__icon" />
        <h2 id="install-guide-title">{guide.title}</h2>
        <ol>
          {guide.steps.map((step) => <li key={step}>{step}</li>)}
        </ol>
        {guide.note && <p>{guide.note}</p>}
      </div>
    </div>,
    document.body
  )
}

// Some sozinho quando a NODON já está aberta como app
const InstallAppButton = ({ className = '', iconClassName = '', iconOnly = false }) => {
  const { hidden } = useSyncExternalStore(subscribeInstall, getInstallSnapshot)
  const [guideOpen, setGuideOpen] = useState(false)
  const [closeGuide] = useState(() => () => setGuideOpen(false))

  if (hidden) return null

  const handleClick = async () => {
    if (!getInstallSnapshot().canPrompt) {
      setGuideOpen(true)
      return
    }
    if (!(await promptInstall())) setGuideOpen(true)
  }

  return (
    <>
      <button type="button" className={className} onClick={handleClick} title="Baixar app" aria-label="Baixar app">
        <FontAwesomeIcon icon={faDownload} className={iconClassName} />
        {!iconOnly && <span>Baixar app</span>}
      </button>
      {guideOpen && <InstallGuide onClose={closeGuide} />}
    </>
  )
}

export default InstallAppButton
