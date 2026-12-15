import { useEffect, useState } from 'react'
import { useAuth } from '../context/useAuth'
import GuestHomeChat from '../components/GuestHomeChat/GuestHomeChat'
import { isFreeTrialUser, readFreeUses, writeFreeUses } from '../components/GuestHomeChat/guestHomeChatConfig'
import { buscarConexaoWhatsApp, temWhatsAppConectado } from '../utils/whatsapp'
import './PlatformChat.css'

// Chat da área logada: o mesmo chat da home (mesma identidade e comportamento).
// Conta nova sem plano: interações grátis e, ao acabar, o plano para comprar.
// Plano ativo: chat liberado, com histórico e "Novo chat" pela barra lateral.
export default function PlatformChat() {
  const { user, selectedClinicData } = useAuth()
  const freeTrial = isFreeTrialUser(user)

  // As interações grátis são as mesmas no site e no WhatsApp: soma o que foi usado lá antes de abrir
  const [pronto, setPronto] = useState(() => !freeTrial || !temWhatsAppConectado())
  useEffect(() => {
    if (pronto) return
    let cancelado = false
    buscarConexaoWhatsApp({ timeout: 4000 })
      .then(({ usosGratis }) => writeFreeUses(Math.max(readFreeUses(), Number(usosGratis) || 0)))
      .catch(() => {})
      .finally(() => !cancelado && setPronto(true))
    return () => {
      cancelado = true
    }
  }, [pronto])

  // Mesmo consultório que o chat antigo usava (plano só chat usa o próprio usuário)
  const planoAcesso = localStorage.getItem('planoAcesso')
  const soChat = planoAcesso === 'chat'
  const clienteMasterId = soChat
    ? user?.id
    : selectedClinicData?.clienteMasterId || selectedClinicData?.clienteMaster?.id || selectedClinicData?.id || user?.id

  if (!pronto) return <div className="platform-free-chat" aria-busy="true" />

  return (
    <div className="platform-free-chat">
      <GuestHomeChat
        key={freeTrial ? 'free' : 'paid'}
        embedded
        mode={freeTrial ? 'free' : 'paid'}
        clienteMasterId={clienteMasterId}
        masterHeader={soChat || freeTrial}
      />
    </div>
  )
}
