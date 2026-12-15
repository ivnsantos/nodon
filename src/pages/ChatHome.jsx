import { useState } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faArrowRightToBracket, faTableColumns } from '@fortawesome/free-solid-svg-icons'
import { NODON_LOGO_LIGHT_BG } from '../utils/nodonLogos'
import { useAuth } from '../context/useAuth'
import GuestHomeChat from '../components/GuestHomeChat/GuestHomeChat'
import InstallAppButton from '../components/InstallApp/InstallAppButton'
import './ChatHome.css'

// A home da NODON é só o chat: cabeçalho enxuto + conversa em tela cheia
const ChatHome = () => {
  const navigate = useNavigate()
  const { user, logout } = useAuth()
  const [searchParams] = useSearchParams()
  // Aberto pelo ícone do app e já logado: vai direto para a plataforma
  const [abrirPlataforma] = useState(() => !!user && searchParams.get('origem') === 'app')

  // Logado: "Entrar" troca de conta (sai da atual e abre o login)
  const goToLogin = async () => {
    if (user) await logout()
    navigate('/login')
  }

  if (abrirPlataforma) return <Navigate to="/app" replace />

  return (
    <div className="chat-home chat-home--only">
      <header className="chat-home-only__header">
        <img
          src={NODON_LOGO_LIGHT_BG}
          alt="NODON"
          className="chat-home-only__logo"
          onClick={() => navigate('/')}
        />
        <div className="chat-home-only__actions">
          <InstallAppButton className={`chat-home-only__login chat-home-only__login--secondary chat-home-only__install ${user ? 'is-logged' : ''}`} />
          {user ? (
            <button
              type="button"
              className="chat-home-only__login chat-home-only__login--secondary"
              onClick={goToLogin}
              title="Entrar com outra conta"
            >
              <FontAwesomeIcon icon={faArrowRightToBracket} />
              <span>Entrar</span>
            </button>
          ) : null}
          <button
            type="button"
            className="chat-home-only__login"
            onClick={() => (user ? navigate('/app') : navigate('/login'))}
          >
            <FontAwesomeIcon icon={user ? faTableColumns : faArrowRightToBracket} />
            <span>{user ? 'Ir para a plataforma' : 'Entrar'}</span>
          </button>
        </div>
      </header>

      <main className="chat-home-only__main">
        <GuestHomeChat />
      </main>
    </div>
  )
}

export default ChatHome
