import { useEffect, useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faWhatsapp } from '@fortawesome/free-brands-svg-icons'
import { buscarConexaoWhatsApp, desconectarWhatsApp, linkWhatsApp } from '../../utils/whatsapp'
import '../../pages/ConectarWhatsApp.css'

// Perfil: NODON no WhatsApp. Só aparece quando o canal está ligado no servidor.
export default function WhatsAppCard() {
  const [conexao, setConexao] = useState(null)
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)

  useEffect(() => {
    let cancelado = false
    const buscar = () => buscarConexaoWhatsApp().then((dados) => !cancelado && setConexao(dados)).catch(() => {})
    buscar()
    // A conexão é feita em outra aba ou no celular: atualiza quando a pessoa volta
    window.addEventListener('focus', buscar)
    return () => {
      cancelado = true
      window.removeEventListener('focus', buscar)
    }
  }, [])

  if (!conexao?.ativo || !conexao.numero) return null

  const desconectar = async () => {
    setErro('')
    setEnviando(true)
    try {
      setConexao(await desconectarWhatsApp())
    } catch {
      setErro('Não foi possível desconectar agora. Tente de novo em instantes.')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <div className="perfil-card perfil-wa">
      <FontAwesomeIcon icon={faWhatsapp} className="perfil-wa__icone" />
      <div className="perfil-wa__texto">
        <h3>NODON no WhatsApp</h3>
        <p>
          {conexao.conectado
            ? `Conectado ao número de final ${conexao.finalTelefone}. As conversas aparecem aqui também.`
            : 'Converse com a NODON pelo WhatsApp usando esta conta. Mande a mensagem e toque no link que você receber.'}
        </p>
        {erro ? <p className="conectar-wa__erro" role="alert">{erro}</p> : null}
      </div>
      <div className="perfil-wa__acoes">
        <a
          className="conectar-wa__btn"
          href={linkWhatsApp(conexao.numero, conexao.conectado ? '' : 'Quero conectar minha conta NODON')}
          target="_blank"
          rel="noopener noreferrer"
        >
          {conexao.conectado ? 'Abrir conversa' : 'Conectar WhatsApp'}
        </a>
        {conexao.conectado ? (
          <button type="button" className="conectar-wa__btn conectar-wa__btn--sec" onClick={desconectar} disabled={enviando}>
            Desconectar
          </button>
        ) : null}
      </div>
    </div>
  )
}
