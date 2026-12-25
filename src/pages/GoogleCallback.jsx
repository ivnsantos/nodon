import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/useAuth'
import './Auth.css'

const GoogleCallback = () => {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const { setUser } = useAuth()
  const [error, setError] = useState('')
  const [processing, setProcessing] = useState(true)
  // Processa o retorno uma vez só (o React em desenvolvimento roda efeitos duas vezes)
  const handledRef = useRef(false)

  useEffect(() => {
    if (handledRef.current) return
    handledRef.current = true

    const processCallback = async () => {
      try {
        // Pegar parâmetros da URL
        const token = searchParams.get('token')
        const isNewUser = searchParams.get('isNewUser') === 'true'
        const userDataParam = searchParams.get('user')
        const errorParam = searchParams.get('error')

        let parsedUser = null
        if (userDataParam) {
          try {
            parsedUser = JSON.parse(decodeURIComponent(userDataParam))
          } catch {
            parsedUser = null
          }
        }

        // Login/cadastro com Google iniciado pelo chat da home (marcação válida por 15 min)
        const PENDING_KEY = 'nodon_chat_google_pending'
        const pendingAt = Number(localStorage.getItem(PENDING_KEY) || 0)
        const fromChat =
          sessionStorage.getItem(PENDING_KEY) === '1' ||
          (pendingAt > 0 && Date.now() - pendingAt < 15 * 60 * 1000)
        sessionStorage.removeItem(PENDING_KEY)
        localStorage.removeItem(PENDING_KEY)

        // Volta para o chat da home, que termina o login ou o cadastro.
        // Conta nova SEMPRE vai para o chat (nunca para uma página de checkout).
        if (fromChat || isNewUser) {
          navigate('/', {
            replace: true,
            state: {
              googleAuth: {
                error: errorParam ? decodeURIComponent(errorParam) : null,
                token: isNewUser ? null : token,
                user: isNewUser ? null : parsedUser,
                isNewUser,
                email: searchParams.get('email') || parsedUser?.email || '',
                nome: searchParams.get('nome') || parsedUser?.nome || '',
                googleId: searchParams.get('googleId') || '',
                foto: searchParams.get('foto') || ''
              }
            }
          })
          return
        }

        // Verificar se houve erro
        if (errorParam) {
          setError(decodeURIComponent(errorParam))
          setProcessing(false)
          return
        }

        // Verificar se tem token (só para usuários existentes)
        if (!token) {
          setError('Token não encontrado. Tente fazer login novamente.')
          setProcessing(false)
          return
        }

        // Usuário já existe - salvar sessão onde o AuthContext lê (localStorage)
        localStorage.setItem('token', token)
        if (parsedUser) {
          localStorage.setItem('user', JSON.stringify(parsedUser))
          setUser(parsedUser)
        }

        // Redirecionar para seleção de clínica
        navigate('/select-clinic')
      } catch (err) {
        console.error('Erro no callback do Google:', err)
        setError('Erro ao processar login. Tente novamente.')
        setProcessing(false)
      }
    }

    processCallback()
  }, [searchParams, navigate, setUser])

  // Tela de loading/erro
  return (
    <div className="auth-container-modern">
      <div className="auth-right-panel" style={{ gridColumn: '1 / -1' }}>
        <div className="auth-form-container">
          <div className="auth-header-modern">
            {processing ? (
              <>
                <h2>Processando login...</h2>
                <p>Aguarde enquanto validamos suas credenciais</p>
                <div style={{ 
                  marginTop: '2rem',
                  display: 'flex',
                  justifyContent: 'center'
                }}>
                  <div style={{
                    width: '40px',
                    height: '40px',
                    border: '4px solid rgba(14, 165, 233, 0.3)',
                    borderTopColor: '#0ea5e9',
                    borderRadius: '50%',
                    animation: 'spin 1s linear infinite'
                  }} />
                </div>
                <style>{`
                  @keyframes spin {
                    to { transform: rotate(360deg); }
                  }
                `}</style>
              </>
            ) : (
              <>
                <h2>Erro no login</h2>
                <div className="error-message-modern" style={{ marginTop: '1rem' }}>
                  {error}
                </div>
                <button 
                  className="auth-button-modern" 
                  style={{ marginTop: '2rem' }}
                  onClick={() => navigate('/login')}
                >
                  Voltar para o login
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

export default GoogleCallback

