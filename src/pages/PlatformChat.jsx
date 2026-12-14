import { useAuth } from '../context/useAuth'
import Chat from './Chat'
import GuestHomeChat from '../components/GuestHomeChat/GuestHomeChat'
import { isFreeTrialUser } from '../components/GuestHomeChat/guestHomeChatConfig'
import './PlatformChat.css'

// Chat da área logada. Quem acabou de se cadastrar pelo chat da home (sem plano pago)
// continua no mesmo chat: interações grátis e, ao acabar, o plano para comprar.
export default function PlatformChat() {
  const { user } = useAuth()
  if (isFreeTrialUser(user)) {
    return (
      <div className="platform-free-chat">
        <GuestHomeChat embedded />
      </div>
    )
  }
  return <Chat />
}
