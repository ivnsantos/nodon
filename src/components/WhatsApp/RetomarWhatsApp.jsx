import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../../context/useAuth'
import { lerCodigoWhatsApp } from '../../utils/whatsapp'

const DEPOIS_DO_LOGIN = /^\/(app|select-clinic|assinatura-pendente)(\/|$)/

// Veio do link do WhatsApp e entrou por outra tela (Google ou login): volta para confirmar a conexão
export default function RetomarWhatsApp() {
  const { user } = useAuth()
  const { pathname } = useLocation()
  if (!user || !DEPOIS_DO_LOGIN.test(pathname) || !lerCodigoWhatsApp()) return null
  return <Navigate to="/conectar-whatsapp" replace />
}
