import { useCallback, useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import api from '../../utils/api'
import '../Layout/SidebarGpt.css'

// Agrupa conversas como o ChatGPT: Hoje, Ontem, 7 dias, 30 dias, Mais antigas
const agruparConversas = (lista) => {
  const hoje = new Date()
  hoje.setHours(0, 0, 0, 0)
  const dia = 24 * 60 * 60 * 1000
  const grupos = new Map()
  lista.forEach((conv) => {
    const d = conv.data ? new Date(conv.data) : null
    const diff = d ? Math.floor((hoje - new Date(d).setHours(0, 0, 0, 0)) / dia) : 999
    const nome = diff <= 0 ? 'Hoje' : diff === 1 ? 'Ontem' : diff <= 7 ? 'Últimos 7 dias' : diff <= 30 ? 'Últimos 30 dias' : 'Mais antigas'
    if (!grupos.has(nome)) grupos.set(nome, [])
    grupos.get(nome).push(conv)
  })
  return [...grupos.entries()]
}

/** Histórico do chat na barra lateral. Usado na plataforma e na home de quem está logado. */
export default function HistoricoConversas({ userId, aoAbrir }) {
  const navigate = useNavigate()
  const location = useLocation()
  const [conversas, setConversas] = useState([])
  const [estado, setEstado] = useState('carregando')
  const atual = location.pathname === '/app/chat' ? new URLSearchParams(location.search).get('c') : null

  const carregar = useCallback(async () => {
    if (!userId) return
    try {
      const { data } = await api.get('/chat/conversations')
      const lista = data?.data?.data?.conversations || data?.data?.conversations || []
      setConversas(
        lista
          .map((conv) => ({ id: String(conv.id), titulo: (conv.title || 'Nova conversa').trim(), data: conv.updatedAt || conv.createdAt }))
          .sort((a, b) => new Date(b.data || 0) - new Date(a.data || 0))
      )
      setEstado('pronto')
    } catch {
      setEstado('erro')
    }
  }, [userId])

  useEffect(() => {
    carregar()
    window.addEventListener('nodon:conversas-atualizadas', carregar)
    return () => window.removeEventListener('nodon:conversas-atualizadas', carregar)
  }, [carregar])

  return (
    <div className="gpt-sb__history">
      {conversas.length === 0 ? (
        estado === 'erro' ? (
          <p className="gpt-sb__empty">
            Não consegui carregar suas conversas.{' '}
            <button type="button" className="gpt-sb__retry" onClick={carregar}>Tentar de novo</button>
          </p>
        ) : estado === 'pronto' ? (
          <p className="gpt-sb__empty">Suas conversas aparecem aqui.</p>
        ) : null
      ) : (
        agruparConversas(conversas).map(([grupo, itens]) => (
          <div key={grupo} className="gpt-sb__hgroup">
            <div className="gpt-sb__hlabel">{grupo}</div>
            {itens.map((conv) => (
              <button
                key={conv.id}
                type="button"
                className={`gpt-sb__conv ${atual === conv.id ? 'is-active' : ''}`}
                onClick={() => { navigate(`/app/chat?c=${conv.id}`); aoAbrir?.() }}
                title={conv.titulo}
              >
                {conv.titulo}
              </button>
            ))}
          </div>
        ))
      )}
    </div>
  )
}
