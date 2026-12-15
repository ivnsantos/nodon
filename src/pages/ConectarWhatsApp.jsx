import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faWhatsapp } from '@fortawesome/free-brands-svg-icons'
import { useAuth } from '../context/useAuth'
import { NODON_LOGO_LIGHT_BG } from '../utils/nodonLogos'
import { CHAT_GOOGLE_PENDING_KEY } from '../components/GuestHomeChat/GuestHomeChat'
import ChatInlineRegister from '../components/GuestHomeChat/ChatInlineRegister'
import { conectarWhatsApp, consultarCodigoWhatsApp, lerCodigoWhatsApp, limparCodigoWhatsApp, linkWhatsApp } from '../utils/whatsapp'
import '../components/GuestHomeChat/GuestHomeChat.css'
import './ConectarWhatsApp.css'

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api'
const mensagemDe = (error, padrao) => error.response?.data?.message || padrao

// Aberta pelo link que a NODON manda no WhatsApp: cria a conta (ou usa a atual) e conecta ao número
export default function ConectarWhatsApp() {
  const navigate = useNavigate()
  const { user, loading, logout } = useAuth()
  const [codigo] = useState(lerCodigoWhatsApp)
  const [finalTelefone, setFinalTelefone] = useState('')
  const [conexao, setConexao] = useState(null)
  const [erro, setErro] = useState('')
  const [linkInvalido, setLinkInvalido] = useState(!codigo)
  const [enviando, setEnviando] = useState(false)

  useEffect(() => {
    if (!codigo) return
    let cancelado = false
    consultarCodigoWhatsApp(codigo)
      .then((dados) => !cancelado && setFinalTelefone(dados.finalTelefone))
      .catch((error) => {
        if (cancelado) return
        if (error.response?.status === 400) {
          limparCodigoWhatsApp()
          setLinkInvalido(true)
        } else {
          setErro('Não foi possível conferir o link agora. Recarregue a página em instantes.')
        }
      })
    return () => {
      cancelado = true
    }
  }, [codigo])

  const confirmar = async () => {
    setErro('')
    setEnviando(true)
    try {
      const resultado = await conectarWhatsApp(codigo)
      limparCodigoWhatsApp()
      setConexao(resultado)
    } catch (error) {
      setErro(mensagemDe(error, 'Não foi possível conectar agora. Tente de novo em instantes.'))
    } finally {
      setEnviando(false)
    }
  }

  // Volta do Google para a área logada, e de lá para cá (RetomarWhatsApp)
  const entrarComGoogle = () => {
    sessionStorage.setItem(CHAT_GOOGLE_PENDING_KEY, '1')
    localStorage.setItem(CHAT_GOOGLE_PENDING_KEY, String(Date.now()))
    window.location.href = `${API_BASE_URL}/auth/google`
  }

  const sair = () => {
    limparCodigoWhatsApp()
    navigate(user ? '/app' : '/', { replace: true })
  }

  const conteudo = () => {
    if (conexao) {
      return (
        <div className="conectar-wa__card">
          <h1>WhatsApp conectado</h1>
          <p>Suas conversas do WhatsApp agora aparecem também na plataforma.</p>
          {conexao.numero ? (
            <a className="conectar-wa__btn" href={linkWhatsApp(conexao.numero)}>Voltar para o WhatsApp</a>
          ) : null}
          <button type="button" className="conectar-wa__btn conectar-wa__btn--sec" onClick={sair}>Abrir a plataforma</button>
        </div>
      )
    }
    if (linkInvalido) {
      return (
        <div className="conectar-wa__card">
          <h1>Este link não vale mais</h1>
          <p>Mande uma mensagem para a NODON no WhatsApp e você recebe um link novo.</p>
          <button type="button" className="conectar-wa__btn conectar-wa__btn--sec" onClick={sair}>Ir para a NODON</button>
        </div>
      )
    }
    if (loading) return <p className="conectar-wa__espera">Carregando...</p>
    if (!user) {
      return (
        <>
          <p className="conectar-wa__contexto">
            Crie sua conta para continuar a conversa no WhatsApp{finalTelefone ? ` de final ${finalTelefone}` : ''}.
          </p>
          {erro ? <p className="conectar-wa__erro" role="alert">{erro}</p> : null}
          <ChatInlineRegister onGoogle={entrarComGoogle} />
        </>
      )
    }
    return (
      <div className="conectar-wa__card">
        <h1>Conectar seu WhatsApp?</h1>
        <p>
          O WhatsApp de final <strong>{finalTelefone || '····'}</strong> vai usar a conta <strong>{user.email || user.nome}</strong>.
        </p>
        <p className="conectar-wa__alerta">Confirme só se esse número for seu. Quem usa esse WhatsApp passa a conversar com o seu plano.</p>
        {erro ? <p className="conectar-wa__erro" role="alert">{erro}</p> : null}
        <button type="button" className="conectar-wa__btn" onClick={confirmar} disabled={enviando || !finalTelefone}>
          {enviando ? 'Conectando...' : 'Sim, conectar'}
        </button>
        <button type="button" className="conectar-wa__btn conectar-wa__btn--sec" onClick={sair} disabled={enviando}>Agora não</button>
        <button type="button" className="conectar-wa__link" onClick={async () => { await logout(); navigate('/login') }} disabled={enviando}>
          Usar outra conta
        </button>
      </div>
    )
  }

  return (
    <div className="conectar-wa">
      <main className="conectar-wa__main">
        <div className="conectar-wa__marcas" aria-hidden="true">
          <img src={NODON_LOGO_LIGHT_BG} alt="" />
          <FontAwesomeIcon icon={faWhatsapp} />
        </div>
        {conteudo()}
      </main>
    </div>
  )
}
