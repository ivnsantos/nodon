import { useLocation, useNavigate } from 'react-router-dom'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faArrowRightToBracket } from '@fortawesome/free-solid-svg-icons'
import { useAuth } from '../../context/useAuth'
import './LoginShortcut.css'

// Páginas que já têm o próprio botão de login no topo
const HAS_OWN_LOGIN = ['/', '/chat', '/gestao', '/login', '/lp/estudante', '/lp/dentista', '/lp/dentista-pro', '/lp/dentista-pro-v2']

// Páginas abertas a pacientes por link (formulários, agendamento): sem login para não confundir
const PATIENT_PREFIXES = [
  '/auth/',
  '/agendamento-publico',
  '/confirmar-agendamento',
  '/responder-anamnese',
  '/anamnese-entrada',
  '/anamneses/publica',
  '/feedback/novo',
  '/responder-questionario',
  '/questionario',
  '/questionarios/resposta'
]

// Telas em que a pessoa já tem sessão, mas ainda não entrou na plataforma:
// "Entrar" serve para trocar de conta (sai da atual e abre o login)
const SWITCH_ACCOUNT_PATHS = ['/verify-email']

/**
 * Botão "Entrar" para quem não está logado.
 * Sem props: fixo no topo de toda página pública que não tem login próprio.
 * Com `inline`: dentro do cabeçalho de uma página (ex.: landing pages com menu).
 */
export default function LoginShortcut({ inline = false }) {
  const { user, loading, logout } = useAuth()
  const { pathname } = useLocation()
  const navigate = useNavigate()

  const goToLogin = async () => {
    if (user) await logout()
    navigate('/login')
  }

  if (loading) return null
  if (user && !SWITCH_ACCOUNT_PATHS.includes(pathname)) return null
  if (inline) {
    return (
      <button type="button" className="login-shortcut login-shortcut--inline" onClick={goToLogin}>
        <FontAwesomeIcon icon={faArrowRightToBracket} />
        <span>Entrar</span>
      </button>
    )
  }
  if (pathname.startsWith('/app')) return null
  if (HAS_OWN_LOGIN.includes(pathname)) return null
  if (PATIENT_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return null

  return (
    <button
      type="button"
      className="login-shortcut"
      onClick={goToLogin}
      title={user ? 'Entrar com outra conta' : 'Entrar'}
    >
      <FontAwesomeIcon icon={faArrowRightToBracket} />
      <span>Entrar</span>
    </button>
  )
}
