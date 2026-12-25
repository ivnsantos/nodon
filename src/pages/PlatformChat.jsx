import { useAuth } from '../context/useAuth'
import GuestHomeChat from '../components/GuestHomeChat/GuestHomeChat'
import { isFreeTrialUser } from '../components/GuestHomeChat/guestHomeChatConfig'
import './PlatformChat.css'

// Chat da área logada: o mesmo chat da home (mesma identidade e comportamento).
// Conta sem plano: perguntas grátis por dia e, ao acabar, o plano para comprar.
// Plano ativo: chat liberado, com histórico e "Novo chat" pela barra lateral.
export default function PlatformChat() {
  const { user, selectedClinicData } = useAuth()
  const freeTrial = isFreeTrialUser(user)

  // Mesmo consultório que o chat antigo usava (plano só chat usa o próprio usuário)
  const planoAcesso = localStorage.getItem('planoAcesso')
  const soChat = planoAcesso === 'chat'
  const clienteMasterId = soChat
    ? user?.id
    : selectedClinicData?.clienteMasterId || selectedClinicData?.clienteMaster?.id || selectedClinicData?.id || user?.id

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
