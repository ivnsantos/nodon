import { useState, useEffect, useCallback } from 'react'
import { Outlet, useNavigate, useLocation } from 'react-router-dom'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { 
  faChartBar, faUsers, faFileAlt, faComments, faSignOutAlt, faUserFriends,
  faBars, faTimes, faUserMd, faChevronLeft, faChevronRight, faUserCircle, faBuilding,
  faCalendarAlt, faClipboardQuestion, faComment, faDollarSign, faStickyNote,
  faFileInvoiceDollar, faImages, faPenToSquare, faChevronDown, faBriefcaseMedical
} from '@fortawesome/free-solid-svg-icons'
import api from '../../utils/api'
import { isFreeTrialUser } from '../GuestHomeChat/guestHomeChatConfig'
import InstallAppButton from '../InstallApp/InstallAppButton'
import './SidebarGpt.css'
import { useAuth } from '../../context/useAuth'
import { useChatHeader } from '../../context/ChatHeaderContext'
import ChatHeader from '../ChatHeader'
import { NODON_LOGO_LIGHT_BG as nodoLogo } from '../../utils/nodonLogos'
import './Layout.css'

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

const Layout = () => {
  const navigate = useNavigate()
  const location = useLocation()
  const { user, logout, selectedClinicData, selectedClinicId, setSelectedClinicId, isUsuario, clearUserComumId, planoAcesso } = useAuth()
  const { chatHeaderContent } = useChatHeader() || {}
  const isChatPage = location.pathname === '/app/chat'
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [sidebarMinimized, setSidebarMinimized] = useState(false)
  const [expandedSubmenu, setExpandedSubmenu] = useState(null)
  const [conversas, setConversas] = useState([])
  const [gestaoAberta, setGestaoAberta] = useState(false)
  const freeTrial = isFreeTrialUser(user)
  const conversaAtual = new URLSearchParams(location.search).get('c')

  // Histórico de conversas do chat (lista da barra lateral, estilo ChatGPT)
  const carregarConversas = useCallback(async () => {
    if (!user || freeTrial) return
    try {
      const response = await api.get('/chat/conversations')
      let data = response.data
      if (data?.data?.data) data = data.data.data
      else if (data?.data) data = data.data
      const lista = Array.isArray(data)
        ? data
        : data?.conversations || data?.history || data?.chats || []
      setConversas(
        lista
          .map((conv) => {
            const firstUser = Array.isArray(conv.messages) ? conv.messages.find((m) => m.role === 'user') : null
            return {
              id: conv.conversationId || conv.id || conv._id,
              titulo: (conv.title || conv.mensagem || conv.message || conv.userMessage || firstUser?.content || 'Nova conversa').trim(),
              data: conv.updatedAt || conv.updated_at || conv.created_at || conv.createdAt
            }
          })
          .filter((conv) => conv.id)
          .sort((a, b) => new Date(b.data || 0) - new Date(a.data || 0))
      )
    } catch {
      /* sem histórico: a lista fica vazia */
    }
  }, [user, freeTrial])

  useEffect(() => {
    carregarConversas()
    const onChange = () => carregarConversas()
    window.addEventListener('nodon:conversas-atualizadas', onChange)
    return () => window.removeEventListener('nodon:conversas-atualizadas', onChange)
  }, [carregarConversas])
  
  // Carregar dados completos do cliente master ao acessar /app
  // Isso garante que sempre temos os dados atualizados do plano, incluindo limiteAnalises
  // A API /api/clientes-master/complete retorna: { clienteMaster, user, assinatura, plano, usuarios, relacionamento }
  useEffect(() => {
    let isMounted = true
    
    const loadClinicData = async () => {
      // Verificar se é plano estudante - se for, não precisa carregar dados de consultório
      const PLANOS_ESTUDANTE = [
        '3aa6ec3e-be03-41f4-a0e6-46b52e4f1da7', // Plano Estudante
        '1503826a-ee30-4fa9-9955-c77d11fe44ed'  // Plano Estudante PRO
      ]
      const isPlanoEstudante = PLANOS_ESTUDANTE.includes(user?.assinatura?.planoId) || 
                               PLANOS_ESTUDANTE.includes(user?.planoId) ||
                               PLANOS_ESTUDANTE.includes(user?.assinatura?.plano?.id)
      
      // Se for plano estudante, não carregar dados de consultório
      if (isPlanoEstudante) {
        return
      }
      
      // Carregar dados quando:
      // 1. Tiver selectedClinicId
      // 2. Estiver na rota /app
      // 3. Não tiver selectedClinicData OU não tiver plano (para garantir dados atualizados)
      const hasPlanoData = selectedClinicData?.plano && selectedClinicData.plano.limiteAnalises !== undefined
      const needsData = !selectedClinicData || !hasPlanoData
      
      if (selectedClinicId && location.pathname.startsWith('/app') && needsData) {
        try {
          if (isMounted) {
            // setSelectedClinicId chama a API /api/clientes-master/complete
            // que retorna todos os dados incluindo plano.limiteAnalises
            await setSelectedClinicId(selectedClinicId)
          }
        } catch (error) {
          console.error('Erro ao carregar dados do cliente master:', error)
        }
      }
    }
    
    loadClinicData()
    
    return () => {
      isMounted = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedClinicId, location.pathname, user])
  
  // Usar APENAS os atributos: nomeEmpresa, logo, cor, documento
  const clinicLogo = (selectedClinicData?.logo && selectedClinicData.logo !== null) ? selectedClinicData.logo : nodoLogo
  const clinicName = (selectedClinicData?.nomeEmpresa && selectedClinicData.nomeEmpresa !== null) ? selectedClinicData.nomeEmpresa : 'NODON'
  const userName = (user?.nome || 'Usuário').split(' ')[0]
  // Função para obter primeiro e último nome
  const getFirstAndLastName = (fullName) => {
    if (!fullName) return 'Usuário'
    const names = fullName.trim().split(' ')
    if (names.length === 1) return names[0]
    return `${names[0]} ${names[names.length - 1]}`
  }
  const userDisplayName = getFirstAndLastName(user?.nome)
  const clinicColor = (selectedClinicData?.cor && selectedClinicData.cor !== null) ? selectedClinicData.cor : '#0ea5e9'
  const clinicDocumento = (selectedClinicData?.documento && selectedClinicData.documento !== null) ? selectedClinicData.documento : null
  

  const allMenuItems = [
    { path: '/app/dashboard', label: 'Dashboard', icon: faChartBar },
    { path: '/app/clientes', label: 'Clientes', icon: faUsers },
    { path: '/app/anamneses', label: 'Anamnese', icon: faClipboardQuestion },
    { path: '/app/diagnosticos', label: 'Diagnósticos', icon: faFileAlt },
    { path: '/app/orcamentos', label: 'Orçamentos', icon: faFileInvoiceDollar },
    { path: '/app/precificacao', label: 'Precificação', icon: faDollarSign },
    { path: '/app/calendario', label: 'Agenda', icon: faCalendarAlt },
    { path: '/app/feedback', label: 'Feedback', icon: faComment },
    { path: '/app/chat', label: 'Chat IA NODON', icon: faComments },
    { path: '/app/anotacoes', label: 'Anotações', icon: faStickyNote },
    { path: '/app/galeria', label: 'Galeria', icon: faImages },
    { 
      path: '/app/perfil', 
      label: 'Perfil', 
      icon: faUserCircle
    },
  ]

  // Obter limiteAnalises do plano retornado pela API /api/clientes-master/complete
  // A estrutura é: selectedClinicData.plano.limiteAnalises
  const limiteAnalises = selectedClinicData?.plano?.limiteAnalises ?? null

  // Filtrar menu items baseado no tipo de relacionamento e acesso do plano
  let menuItems = allMenuItems
  
  /**
   * REGRA PRINCIPAL DE FILTRO DO MENU:
   * 
   * Se limiteAnalises === 0 (plano sem análises):
   *   - Mostrar APENAS: Chat IA e Perfil
   *   - Dashboard NÃO deve aparecer
   *   - Redirecionar /app para /app/chat automaticamente
   * 
   * Caso contrário (limiteAnalises > 0 ou null):
   *   - Aplicar filtros normais (tipo de usuário, planoAcesso, etc.)
   */
  if (limiteAnalises === 0) {
    // Plano sem análises: Chat IA, Anotações e Perfil (sem Dashboard)
    menuItems = menuItems.filter(item => 
      (item.path === '/app/chat' || item.path === '/app/anotacoes' || item.path === '/app/galeria' || item.path === '/app/perfil') &&
      item.path !== '/app' // Excluir Dashboard
    )
  } else {
    // Se for tipo "usuario", não mostrar "Anamneses"
    if (isUsuario()) {
      menuItems = menuItems.filter(item => item.path !== '/app/anamneses')
    }
    
    // Filtrar baseado no acesso do plano
    if (planoAcesso === 'chat') {
      // Se acesso for "chat", mostrar Chat, Anotações e Perfil
      menuItems = menuItems.filter(item => 
        item.path === '/app/chat' || 
        item.path === '/app/anotacoes' ||
        item.path === '/app/galeria' ||
        item.path === '/app/perfil'
      )
    } else if (planoAcesso === 'all') {
      // Se acesso for "all", mostrar todos (já filtrado acima se for usuário comum)
      // Não precisa fazer nada, já tem todos os itens
    }
    // Se planoAcesso for null ou undefined, mostrar todos (compatibilidade)
    
    // Anamneses só aparece se Diagnósticos também aparecer
    const diagnosticosVisivel = menuItems.some(item => item.path === '/app/diagnosticos')
    if (!diagnosticosVisivel) {
      menuItems = menuItems.filter(item => item.path !== '/app/anamneses')
    }
  }

  // Itens de gestão (tudo que não é chat, anotações e perfil)
  const gestaoItems = menuItems.filter(
    (item) => !['/app/chat', '/app/anotacoes', '/app/galeria', '/app/perfil'].includes(item.path)
  )
  const gestaoAtiva = gestaoItems.some(
    (item) => location.pathname === item.path ||
      (item.path === '/app/dashboard' && location.pathname === '/app') ||
      (item.path !== '/app/dashboard' && location.pathname.startsWith(`${item.path}/`))
  )

  const handleLogout = async () => {
    await logout()
    navigate('/login')
  }

  const toggleSidebar = () => {
    setSidebarOpen(!sidebarOpen)
  }

  const closeSidebar = () => {
    setSidebarOpen(false)
  }

  const toggleMinimize = () => {
    setSidebarMinimized(!sidebarMinimized)
  }

  // Função para obter o título da página atual
  const getPageTitle = () => {
    const path = location.pathname
    
    // Verificar rotas específicas primeiro
    if (path === '/app/clientes/novo') return 'Novo Cliente'
    if (path.startsWith('/app/clientes/') && path.includes('/editar')) return 'Editar Cliente'
    if (path.startsWith('/app/clientes/') && path !== '/app/clientes') return 'Detalhes do Cliente'
    if (path === '/app/anamneses/novo') return 'Nova Anamnese'
    if (path.startsWith('/app/anamneses/') && path.includes('/editar')) return 'Editar Anamnese'
    if (path.startsWith('/app/anamneses/') && path !== '/app/anamneses') return 'Detalhes da Anamnese'
    if (path.startsWith('/app/diagnosticos/') && path.includes('/desenho')) return 'Desenho Profissional'
    if (path.startsWith('/app/diagnosticos/') && path !== '/app/diagnosticos') return 'Detalhes da Radiografia'
    if (path === '/app/orcamentos/novo') return 'Novo Orçamento'
    if (path.startsWith('/app/orcamentos/') && path.includes('/editar')) return 'Editar Orçamento'
    if (path.startsWith('/app/orcamentos/') && path !== '/app/orcamentos') return 'Detalhes do Orçamento'
    
    // Se limiteAnalises === 0 e estiver em /app, retornar "Chat IA NODON" (será redirecionado)
    if (limiteAnalises === 0 && path === '/app') {
      return 'Chat IA NODON'
    }
    
    // Procurar no menu
    return menuItems.find(item => item.path === path)?.label || 'Dashboard'
  }

  // Carregar dados do cliente master quando o Layout carregar (apenas se necessário)
  // Este useEffect foi removido pois já temos outro que faz isso de forma mais eficiente

  // Fechar sidebar ao mudar de rota em mobile e expandir submenu se necessário
  useEffect(() => {
    setSidebarOpen(false)
    
    // Expandir submenu automaticamente se a rota atual estiver dentro de um submenu
    const currentItem = allMenuItems.find(item => 
      item.submenu && item.submenu.some(subItem => location.pathname === subItem.path)
    )
    if (currentItem) {
      setExpandedSubmenu(currentItem.path)
    }
  }, [location.pathname])

  // Redirecionar /app para /app/chat quando limiteAnalises === 0
  useEffect(() => {
    if (limiteAnalises === 0 && location.pathname === '/app') {
      navigate('/app/chat', { replace: true })
    }
  }, [limiteAnalises, location.pathname, navigate])

  // Aplicar cor do cliente master como variável CSS
  useEffect(() => {
    if (clinicColor) {
      document.documentElement.style.setProperty('--clinic-primary-color', clinicColor)
    }
  }, [clinicColor])

  return (
    <div className="layout">
      {/* Overlay para mobile */}
      {sidebarOpen && (
        <div className="sidebar-overlay" onClick={closeSidebar}></div>
      )}

      {/* Header mobile com menu e título */}
      <div className="mobile-header">
        <button className="mobile-menu-toggle" onClick={toggleSidebar}>
          <FontAwesomeIcon icon={sidebarOpen ? faTimes : faBars} />
        </button>
        {isChatPage ? (
          <ChatHeader />
        ) : (
          <h2 className="mobile-page-title">{getPageTitle()}</h2>
        )}
      </div>

      <aside className={`sidebar gpt-sb ${sidebarOpen ? 'open' : ''} ${sidebarMinimized ? 'minimized' : ''}`}>
        <div className="gpt-sb__top">
          {!sidebarMinimized && (
            <button type="button" className="gpt-sb__brand" onClick={() => { navigate('/app/chat'); closeSidebar() }}>
              <img src={clinicLogo} alt={clinicName} />
              <span>{clinicName}</span>
            </button>
          )}
          <button
            type="button"
            className="gpt-sb__icon-btn gpt-sb__collapse"
            onClick={toggleMinimize}
            title={sidebarMinimized ? 'Abrir barra lateral' : 'Fechar barra lateral'}
          >
            <FontAwesomeIcon icon={sidebarMinimized ? faChevronRight : faChevronLeft} />
          </button>
        </div>

        <nav className="gpt-sb__nav">
          <button
            type="button"
            className="gpt-sb__item"
            onClick={() => { navigate(`/app/chat?novo=${Date.now()}`); closeSidebar() }}
            title="Novo chat"
          >
            <FontAwesomeIcon icon={faPenToSquare} className="gpt-sb__ico" />
            {!sidebarMinimized && <span>Novo chat</span>}
          </button>
          {(
            <button
              type="button"
              className={`gpt-sb__item ${location.pathname === '/app/anotacoes' ? 'is-active' : ''}`}
              onClick={() => { navigate('/app/anotacoes'); closeSidebar() }}
              title="Anotações"
            >
              <FontAwesomeIcon icon={faStickyNote} className="gpt-sb__ico" />
              {!sidebarMinimized && <span>Anotações</span>}
            </button>
          )}
          <button
            type="button"
            className={`gpt-sb__item ${location.pathname === '/app/galeria' ? 'is-active' : ''}`}
            onClick={() => { navigate('/app/galeria'); closeSidebar() }}
            title="Galeria"
          >
            <FontAwesomeIcon icon={faImages} className="gpt-sb__ico" />
            {!sidebarMinimized && <span>Galeria</span>}
          </button>

          {/* Telas de gestão do consultório: só para planos com acesso completo */}
          {!freeTrial && gestaoItems.length > 0 && (
            <div className="gpt-sb__group">
              <button
                type="button"
                className={`gpt-sb__item ${gestaoAtiva ? 'is-active-soft' : ''}`}
                onClick={() => (sidebarMinimized ? (setSidebarMinimized(false), setGestaoAberta(true)) : setGestaoAberta(!gestaoAberta))}
                title="Consultório"
              >
                <FontAwesomeIcon icon={faBriefcaseMedical} className="gpt-sb__ico" />
                {!sidebarMinimized && <span>Consultório</span>}
                {!sidebarMinimized && (
                  <FontAwesomeIcon icon={faChevronDown} className={`gpt-sb__caret ${gestaoAberta || gestaoAtiva ? 'is-open' : ''}`} />
                )}
              </button>
              {!sidebarMinimized && (gestaoAberta || gestaoAtiva) && (
                <div className="gpt-sb__sub">
                  {gestaoItems.map((item) => {
                    const ativo = location.pathname === item.path ||
                      (item.path === '/app/dashboard' && location.pathname === '/app') ||
                      (item.path !== '/app/dashboard' && location.pathname.startsWith(`${item.path}/`))
                    return (
                      <button
                        key={item.path}
                        type="button"
                        className={`gpt-sb__item gpt-sb__item--sub ${ativo ? 'is-active' : ''}`}
                        onClick={() => { navigate(item.path); closeSidebar() }}
                      >
                        <FontAwesomeIcon icon={item.icon} className="gpt-sb__ico" />
                        <span>{item.label}</span>
                      </button>
                    )
                  })}
                  {planoAcesso !== 'chat' && (
                    <button
                      type="button"
                      className="gpt-sb__item gpt-sb__item--sub"
                      onClick={() => { clearUserComumId(); navigate('/select-clinic'); closeSidebar() }}
                    >
                      <FontAwesomeIcon icon={faBuilding} className="gpt-sb__ico" />
                      <span>Trocar consultório</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </nav>

        {!sidebarMinimized && !freeTrial && (
          <div className="gpt-sb__history">
            {conversas.length === 0 ? (
              <p className="gpt-sb__empty">Suas conversas aparecem aqui.</p>
            ) : (
              agruparConversas(conversas).map(([grupo, itens]) => (
                <div key={grupo} className="gpt-sb__hgroup">
                  <div className="gpt-sb__hlabel">{grupo}</div>
                  {itens.map((conv) => (
                    <button
                      key={conv.id}
                      type="button"
                      className={`gpt-sb__conv ${location.pathname === '/app/chat' && conversaAtual === String(conv.id) ? 'is-active' : ''}`}
                      onClick={() => { navigate(`/app/chat?c=${conv.id}`); closeSidebar() }}
                      title={conv.titulo}
                    >
                      {conv.titulo}
                    </button>
                  ))}
                </div>
              ))
            )}
          </div>
        )}
        {(sidebarMinimized || freeTrial) && <div className="gpt-sb__spacer" />}

        <InstallAppButton className="gpt-sb__item gpt-sb__install" iconClassName="gpt-sb__ico" iconOnly={sidebarMinimized} />

        <div className="gpt-sb__footer">
          <button
            type="button"
            className={`gpt-sb__user ${location.pathname === '/app/perfil' ? 'is-active' : ''}`}
            onClick={() => { navigate('/app/perfil'); closeSidebar() }}
            title="Perfil"
          >
            <span className="gpt-sb__avatar">{userName.charAt(0).toUpperCase()}</span>
            {!sidebarMinimized && (
              <span className="gpt-sb__user-text">
                <strong>{userDisplayName}</strong>
                <small>{freeTrial ? 'Plano grátis' : 'Perfil'}</small>
              </span>
            )}
          </button>
          {!sidebarMinimized && (
            <button type="button" className="gpt-sb__icon-btn" onClick={handleLogout} title="Sair">
              <FontAwesomeIcon icon={faSignOutAlt} />
            </button>
          )}
        </div>
      </aside>

      <main className={`main-content ${sidebarMinimized ? 'sidebar-minimized' : ''}`}>
        <header className="topbar">
          {isChatPage ? (
            <ChatHeader />
          ) : (
            <h2 className="page-title">{getPageTitle()}</h2>
          )}
        </header>
        <div className="content-area">
          <Outlet />
        </div>
      </main>
    </div>
  )
}

export default Layout

