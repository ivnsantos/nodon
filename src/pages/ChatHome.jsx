import { useState } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faArrowRightToBracket, faBars, faPenToSquare, faTableColumns, faTimes } from '@fortawesome/free-solid-svg-icons'
import { NODON_LOGO_LIGHT_BG } from '../utils/nodonLogos'
import { useAuth } from '../context/useAuth'
import GuestHomeChat from '../components/GuestHomeChat/GuestHomeChat'
import InstallAppButton from '../components/InstallApp/InstallAppButton'
import HistoricoConversas from '../components/Historico/HistoricoConversas'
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

  // Celular: o histórico abre como gaveta
  const [historicoAberto, setHistoricoAberto] = useState(false)

  if (abrirPlataforma) return <Navigate to="/app" replace />

  return (
    <div className={`chat-home chat-home--only ${user ? 'tem-historico' : ''}`}>
      {user ? (
        <>
          {historicoAberto ? <div className="chat-home-only__fundo" onClick={() => setHistoricoAberto(false)} /> : null}
          <aside className={`chat-home-only__historico ${historicoAberto ? 'is-open' : ''}`} aria-label="Suas conversas">
            <div className="gpt-sb__top">
              <span className="chat-home-only__historico-titulo">Suas conversas</span>
              <button type="button" className="gpt-sb__icon-btn chat-home-only__fechar" onClick={() => setHistoricoAberto(false)} aria-label="Fechar conversas">
                <FontAwesomeIcon icon={faTimes} />
              </button>
            </div>
            <nav className="gpt-sb__nav">
              <button type="button" className="gpt-sb__item" onClick={() => navigate(`/app/chat?novo=${Date.now()}`)}>
                <FontAwesomeIcon icon={faPenToSquare} className="gpt-sb__ico" />
                <span>Novo chat</span>
              </button>
            </nav>
            <HistoricoConversas userId={user.id} />
          </aside>
        </>
      ) : null}
      <header className="chat-home-only__header">
        {user ? (
          <button type="button" className="chat-home-only__menu" onClick={() => setHistoricoAberto(true)} aria-label="Ver suas conversas">
            <FontAwesomeIcon icon={faBars} />
          </button>
        ) : null}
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
