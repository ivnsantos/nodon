import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import ReactMarkdown from 'react-markdown'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faArrowUp, faImage, faMicrophone, faTimes } from '@fortawesome/free-solid-svg-icons'
import ConversaVoz from '../Voz/ConversaVoz'
import GravadorAudio from '../Voz/GravadorAudio'
import { temVoz } from '../../utils/voz'
import { baixar, erroDe, guardarFotoPronta, pegarLevada, prepararFoto } from '../../utils/galeria'
import { NODON_LOGO_LIGHT_BG } from '../../utils/nodonLogos'
import { useAuth } from '../../context/useAuth'
import ChatInlineRegister from './ChatInlineRegister'
import ChatInlineCheckout from './ChatInlineCheckout'
import api from '../../utils/api'
import {
  hasPaidPlan,
  idVisitante,
  markFreeFunnel,
  pickRandomOpener,
  streamAuthenticatedChat
} from './guestHomeChatConfig'
import './GuestHomeChat.css'

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api'
const MAX_IMAGENS = 4
export const CHAT_GOOGLE_PENDING_KEY = 'nodon_chat_google_pending'
const CHAT_RESUME_KEY = 'nodon_chat_resume'

const GOOGLE_RETRY_KEY = 'nodon_chat_google_retry'

const randomPassword = () => {
  const bytes = new Uint8Array(12)
  window.crypto.getRandomValues(bytes)
  return `G${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}a1!`
}

const markdownComponents = {
  a: ({ node, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer" />
}

const TypingDots = () => (
  <span className="guest-home-chat__typing" aria-label="Digitando">
    <span />
    <span />
    <span />
  </span>
)

// Números em destaque na home
const NUMEROS = [
  [202907, 'perguntas respondidas'],
  [400, 'usuários da saúde']
]

// Conta de zero até o total, desacelerando no fim
const NumeroSubindo = ({ total }) => {
  const [valor, setValor] = useState(() =>
    window.matchMedia('(prefers-reduced-motion: reduce)').matches ? total : 0
  )

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined
    let quadro
    let inicio
    const passo = (agora) => {
      inicio ??= agora
      const t = Math.min((agora - inicio) / 2200, 1)
      setValor(Math.round(total * (1 - (1 - t) ** 4)))
      if (t < 1) quadro = requestAnimationFrame(passo)
    }
    quadro = requestAnimationFrame(passo)
    return () => cancelAnimationFrame(quadro)
  }, [total])

  const texto = total.toLocaleString('pt-BR')
  return (
    <strong aria-label={texto} style={{ minWidth: `${texto.length}ch` }}>
      {valor.toLocaleString('pt-BR')}
    </strong>
  )
}

// Primeira mensagem do chat: apresentação da NODON (não vai para o histórico da IA)
const WELCOME_MESSAGE = {
  role: 'assistant',
  intro: true,
  content: [
    '**Oi, eu sou a NODON: feita para ser a melhor IA da área da saúde.**',
    'Mais de 50 especialidades em um só lugar. Comece agora, é grátis.',
    [
      '- **Voz**: você fala, eu respondo falando',
      '- **Fotos e exames**: mande e pergunte',
      '- **Anotações**: resumos em pastas',
      '- **Galeria**: suas imagens guardadas',
      '- **Aplicativo**: no PC e no celular'
    ].join('\n')
  ].join('\n\n')
}

const withWelcome = (list) => [WELCOME_MESSAGE, ...list.filter((msg) => !msg.intro)]

// Boas-vindas do chat da plataforma (plano ativo)
const paidWelcome = (user) => ({
  role: 'assistant',
  intro: true,
  content: `**Olá${user?.nome ? `, ${user.nome.split(' ')[0]}` : ''}! Como posso ajudar hoje?**\n\nPergunte por texto, voz ou imagem.`
})

const ACABOU_HOJE = 'Suas perguntas grátis de hoje acabaram e voltam amanhã. Para continuar agora, escolha um plano aqui embaixo.'
const PEDIR_CADASTRO = 'Para continuar, crie sua conta grátis aqui embaixo. Você ganha perguntas todo dia, sem cartão, e esta conversa vai junto.'

// Boas-vindas de quem tem conta e ainda não tem plano
const freeWelcome = (user, acabou) => {
  const firstName = user?.nome ? `, ${user.nome.split(' ')[0]}` : ''
  return {
    role: 'assistant',
    intro: true,
    content: acabou
      ? `**Que bom te ver de volta${firstName}!**\n\n${ACABOU_HOJE}`
      : `**Boas-vindas${firstName}!**\n\nPode perguntar por texto, voz ou imagem. Você tem perguntas grátis todo dia.`
  }
}

// O que é conversa de verdade: sem apresentação, avisos do funil e respostas pela metade
const soConversa = (lista) => {
  const limpa = lista.filter((msg) => !msg.intro && !msg.aviso && !msg.typing && msg.content).map(({ role, content }) => ({ role, content }))
  const primeira = limpa.findIndex((msg) => msg.role === 'user')
  return primeira < 0 ? [] : limpa.slice(primeira)
}

const SUGGESTIONS = [
  'Sou estudante de medicina',
  'Sou da enfermagem',
  'Sou da odontologia'
]

export default function GuestHomeChat({ embedded = false, mode = 'free', clienteMasterId = null, masterHeader = true }) {
  const { user, setUser, register, refreshUser } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [registerPrefill, setRegisterPrefill] = useState(null)
  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')
  const [stage, setStage] = useState('guest')
  const [busy, setBusy] = useState(false)
  const [conversationId, setConversationId] = useState(null)
  const [attachedImages, setAttachedImages] = useState([])
  const [gravando, setGravando] = useState(false)
  const [avisoFoto, setAvisoFoto] = useState('')
  const [porVoz, setPorVoz] = useState(false)
  const listRef = useRef(null)
  const ocupadoAgora = useRef(false)
  const enviarAgora = useRef(null)
  const startedRef = useRef(false)
  // Plano e cupom escolhidos numa página de venda (ver ComprarNoChat)
  const [comprar, setComprar] = useState(() => (embedded ? null : location.state?.comprar || null))
  const fileInputRef = useRef(null)

  useEffect(() => {
    if (startedRef.current) return
    startedRef.current = true

    const googleAuth = location.state?.googleAuth
    if (googleAuth) {
      let resume = null
      try {
        resume = JSON.parse(sessionStorage.getItem(CHAT_RESUME_KEY) || 'null')
      } catch {
        resume = null
      }
      sessionStorage.removeItem(CHAT_RESUME_KEY)
      navigate(location.pathname, { replace: true, state: null })
      setMessages(withWelcome(resume?.messages?.length ? resume.messages : [{ role: 'assistant', content: pickRandomOpener() }]))
      finishGoogleAuth(googleAuth, resume?.messages || [])
      return
    }

    if (embedded && mode === 'paid') {
      // Plataforma com plano ativo: mesmo chat da home, liberado
      setStage('paid')
      setMessages([paidWelcome(user)])
      return
    }

    if (embedded) {
      setStage('free')
      setMessages([freeWelcome(user)])
      conferirEstagio()
      return
    }

    if (user && hasPaidPlan(user)) {
      setMessages(withWelcome([{ role: 'assistant', content: comprar ? 'Seu plano já está ativo. É só continuar a conversa por aqui.' : pickRandomOpener() }]))
      setStage('paid')
      return
    }
    if (comprar) {
      // Veio de um botão "Assinar": o plano já abre aqui no chat
      setMessages([{ role: 'assistant', intro: true, content: '**Vamos ativar seu plano.**\n\nÉ tudo por aqui mesmo, em 4 passos rápidos.' }])
      setStage('paywall')
      return
    }
    setMessages(withWelcome([{ role: 'assistant', content: pickRandomOpener() }]))

    if (user) setStage('free')
    conferirEstagio()
  }, [user])

  // Pergunta ao servidor se as perguntas grátis já acabaram, para a tela abrir certa
  const conferirEstagio = async () => {
    try {
      const { data } = await api.get(user ? '/chat/estagio' : `/chat/visitante/${idVisitante()}`)
      const estagio = data?.data?.estagio ?? data?.data?.data?.estagio
      if (estagio === 'planos') {
        setMessages((prev) => (prev.some((msg) => msg.role === 'user') ? prev : [freeWelcome(user, true)]))
        setStage('paywall')
      } else if (estagio === 'cadastro') {
        pushAviso(PEDIR_CADASTRO)
        setStage('register')
      } else if (estagio === 'pago') {
        refreshUser?.()
      }
    } catch {
      /* sem resposta: o servidor avisa na próxima pergunta */
    }
  }

  const boasVindas = () => (mode === 'paid' ? paidWelcome(user) : freeWelcome(user, stage === 'paywall'))

  // Barra lateral da plataforma: ?c=<id> abre uma conversa, ?novo=<n> começa outra
  const [searchParams] = useSearchParams()
  const conversaParam = embedded ? searchParams.get('c') : null
  const novoParam = embedded ? searchParams.get('novo') : null

  useEffect(() => {
    if (!conversaParam || conversaParam === String(conversationId || '')) return
    let cancelado = false
    ;(async () => {
      setBusy(true)
      try {
        const response = await api.get(`/chat/history/${conversaParam}`)
        let data = response.data
        if (data?.data?.data) data = data.data.data
        else if (data?.data) data = data.data
        const lista = Array.isArray(data?.messages) ? data.messages : Array.isArray(data) ? data : []
        const historico = lista
          .filter((msg) => msg.role === 'user' || msg.role === 'assistant')
          .map((msg) => ({
            role: msg.role,
            content: msg.content || msg.mensagem || msg.text || '',
            images: Array.isArray(msg.imageUrls) && msg.imageUrls.length ? msg.imageUrls : undefined
          }))
        if (cancelado) return
        setConversationId(conversaParam)
        setMessages(historico.length ? [...historico, ...(searchParams.get('nova') ? [boasVindas()] : [])] : [boasVindas()])
      } catch {
        if (!cancelado) pushAssistant('Não consegui abrir essa conversa agora. Tente de novo em instantes.')
      } finally {
        if (!cancelado) setBusy(false)
      }
    })()
    return () => {
      cancelado = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversaParam])

  useEffect(() => {
    if (!novoParam) return
    setConversationId(null)
    setMessages([boasVindas()])
    setInput('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [novoParam])

  useEffect(() => {
    const el = listRef.current
    // Na apresentação fica no topo, para o título não sumir em tela pequena
    if (el) el.scrollTop = stage === 'guest' && !messages.some((msg) => msg.role === 'user') ? 0 : el.scrollHeight
  }, [messages, stage, busy])

  // A conversa "começa" na primeira mensagem da pessoa: dispara a animação de entrada
  const started = messages.some((msg) => msg.role === 'user')

  const locked = stage === 'register' || stage === 'paywall' || busy

  const statusLabel = useMemo(() => {
    if (stage === 'paid') return embedded ? '' : 'Plano ativo · chat liberado'
    if (stage === 'paywall') return comprar ? 'Assinatura pelo chat' : 'Suas perguntas grátis voltam amanhã'
    if (stage === 'register') return 'Crie sua conta grátis para continuar'
    return ''
  }, [stage, embedded, comprar])

  const pushAssistant = (content) => {
    setMessages((prev) => [...prev, { role: 'assistant', content }])
  }

  // Recado do funil: aparece no chat, mas não faz parte da conversa
  const pushAviso = (content) => {
    setMessages((prev) => [...prev, { role: 'assistant', aviso: true, content }])
  }

  const sendAuthenticated = async (text, history, extras = {}) => {
    setMessages((prev) => [...prev, { role: 'assistant', content: '', typing: true }])
    const result = await streamAuthenticatedChat({
      message: text,
      history,
      conversationId,
      images: extras.images,
      audioBlob: extras.audioBlob,
      clienteMasterId: clienteMasterId || undefined,
      masterHeader,
      voz: extras.voz,
      visitante: extras.visitante,
      onTranscription: (ouvido) => {
        extras.voz?.aoOuvir?.(ouvido)
        // No lugar de "Áudio enviado", o que a pessoa falou
        setMessages((prev) => prev.map((msg, i) => (i === prev.length - 2 && msg.role === 'user' ? { ...msg, content: ouvido } : msg)))
      },
      onChunk: (chunk) => {
        extras.voz?.aoTexto(chunk)
        setMessages((prev) => {
          const next = [...prev]
          const last = next[next.length - 1]
          if (last?.role === 'assistant') {
            next[next.length - 1] = { ...last, content: chunk, typing: true }
          }
          return next
        })
      }
    })
    if (result.conversationId) {
      if (result.conversationId !== conversationId) {
        // Conversa nova: entra no histórico da barra lateral
        window.dispatchEvent(new Event('nodon:conversas-atualizadas'))
      }
      setConversationId(result.conversationId)
    }
    setMessages((prev) => {
      const next = [...prev]
      const last = next[next.length - 1]
      if (last?.role === 'assistant') {
        next[next.length - 1] = { role: 'assistant', content: result.text, typing: false }
      }
      return next
    })
    return result.estagio
  }

  const juntarImagens = (novas) => {
    setAttachedImages((prev) => {
      const todas = [...prev, ...novas]
      const limite = stage === 'guest' ? 1 : MAX_IMAGENS
      if (todas.length > limite) setAvisoFoto(limite === 1 ? 'Sem conta, dá para mandar uma imagem por vez.' : `Cada mensagem pode ter até ${limite} imagens.`)
      return todas.slice(0, limite)
    })
  }

  // Reduz no navegador: envia mais rápido e cabe no limite do servidor
  const processImageFiles = async (files) => {
    setAvisoFoto('')
    for (const file of files) {
      if (!file.type.startsWith('image/') && !/\.hei[cf]$/i.test(file.name)) continue
      try {
        const { foto, miniatura } = await prepararFoto(file)
        juntarImagens([{ id: Date.now() + Math.random(), data: foto, miniatura, name: file.name }])
      } catch (error) {
        setAvisoFoto(error.message)
      }
    }
  }

  // "Perguntar à NODON" na Galeria: a foto já chega anexada
  useEffect(() => {
    const item = embedded ? pegarLevada() : null
    if (!item) return
    baixar(item.id)
      .then((blob) => prepararFoto(blob))
      .then(({ foto }) => juntarImagens([{ id: item.id, data: foto, name: item.nome, daGaleria: true }]))
      .catch((error) => setAvisoFoto(error.message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // As fotos mandadas no chat ficam na Galeria. Se não couber, avisa sem atrapalhar a conversa.
  const guardarNaGaleria = async (imagens) => {
    for (const imagem of imagens) {
      if (imagem.daGaleria) continue
      try {
        await guardarFotoPronta(imagem)
      } catch (error) {
        if (error.response?.status === 413) return setAvisoFoto(erroDe(error))
        console.error('Galeria:', error)
      }
    }
  }

  // falada: { audio, aoSom, aoTexto, aoFimDoSom, signal } quando vem da conversa por voz. Aí devolve o que aconteceu.
  const handleSend = async (raw, falada, gravado = null) => {
    const text = falada ? '' : (typeof raw === 'string' ? raw : input).trim()
    const imagesToSend = typeof raw === 'string' ? [] : [...attachedImages]
    const audioToSend = falada ? falada.audio : gravado
    const hasContent = Boolean(text || imagesToSend.length || audioToSend)
    if (!hasContent || locked) return { erro: 'Continue pelo chat.', fecha: true }

    if (!falada) setInput('')
    setAttachedImages([])
    setAvisoFoto('')
    const history = messages.filter((msg) => !msg.intro && !msg.aviso).map(({ role, content }) => ({ role, content }))
    const userBits = []
    if (text) userBits.push(text)
    if (audioToSend) userBits.push('Áudio enviado')
    if (imagesToSend.length) userBits.push(`${imagesToSend.length} imagem${imagesToSend.length > 1 ? 'ns' : ''} enviada${imagesToSend.length > 1 ? 's' : ''}`)
    setMessages((prev) => [
      ...prev,
      { role: 'user', content: userBits.join('\n'), images: imagesToSend.map((img) => img.data) }
    ])
    setBusy(true)
    ocupadoAgora.current = true
    let fecha = false

    try {
      const estagio = await sendAuthenticated(text, history, {
        images: imagesToSend.map((img) => img.data),
        audioBlob: audioToSend,
        voz: falada,
        visitante: stage === 'guest'
      })
      if (imagesToSend.length && stage !== 'guest') guardarNaGaleria(imagesToSend)

      // Foi a última pergunta grátis: o próximo passo já aparece no chat
      if (estagio === 'cadastro') {
        pushAviso(`Gostou? ${PEDIR_CADASTRO}`)
        setStage('register')
        fecha = true
      } else if (estagio === 'planos') {
        pushAviso(`Foi ótimo conversar com você! ${ACABOU_HOJE}`)
        setStage('paywall')
        fecha = true
      }
      return { fecha }
    } catch (error) {
      const mensagem = error.message || 'Não consegui responder agora. Tente de novo em instantes.'
      if (error.codigo === 'sem-fala') {
        // Só barulho: pede para repetir, sem deixar rastro no chat
        setMessages((prev) => prev.slice(0, -2))
        setAttachedImages(imagesToSend)
        if (!falada) {
          setInput(text)
          setAvisoFoto(mensagem)
        }
      } else {
        setMessages((prev) => [
          ...(prev[prev.length - 1]?.typing && !prev[prev.length - 1].content ? prev.slice(0, -1) : prev),
          { role: 'assistant', aviso: true, content: mensagem }
        ])
      }
      if (error.codigo === 'cadastro') setStage('register')
      if (error.codigo === 'planos') setStage('paywall')
      return { erro: mensagem, codigo: error.codigo, fecha: ['cadastro', 'planos'].includes(error.codigo) }
    } finally {
      ocupadoAgora.current = false
      setBusy(false)
    }
  }

  enviarAgora.current = handleSend

  const perguntarPorVoz = async (audio, opcoes) => {
    let aoFimDoSom
    const som = new Promise((ok) => { aoFimDoSom = ok })
    // Interrompeu cedo: espera a resposta anterior terminar de ser guardada
    for (let i = 0; i < 100 && ocupadoAgora.current; i++) await new Promise((ok) => setTimeout(ok, 200))
    return { ...(await enviarAgora.current(undefined, { audio, ...opcoes, aoFimDoSom })), som }
  }

  // Leva a conversa da home para a conta. Se não der, a pessoa entra do mesmo jeito.
  const entrarComConversa = async (lista) => {
    const mensagens = soConversa(lista)
    let id = null
    if (mensagens.length) {
      try {
        const { data } = await api.post('/chat/importar', { mensagens: mensagens.slice(-12) })
        id = data?.data?.conversationId ?? data?.data?.data?.conversationId
      } catch (error) {
        console.error('Conversa da home:', error)
      }
    }
    navigate(id ? `/app/chat?c=${id}&nova=1` : '/app/chat', { replace: true })
  }

  const handleGoogleStart = (guardadas) => {
    try {
      const snapshot = soConversa(Array.isArray(guardadas) ? guardadas : messages)
      sessionStorage.setItem(CHAT_RESUME_KEY, JSON.stringify({ messages: snapshot }))
    } catch {
      /* sem espaço no storage: segue sem restaurar a conversa */
    }
    sessionStorage.setItem(CHAT_GOOGLE_PENDING_KEY, '1')
    // Cópia com horário no localStorage: sobrevive se o retorno do Google abrir outra aba
    localStorage.setItem(CHAT_GOOGLE_PENDING_KEY, String(Date.now()))
    window.location.href = `${API_BASE_URL}/auth/google`
  }

  const finishGoogleAuth = async (googleAuth, conversa) => {
    if (googleAuth.error) {
      setStage('register')
      pushAssistant(`Não consegui entrar com o Google: ${googleAuth.error}. Tente de novo ou cadastre com e-mail.`)
      return
    }

    // Usuário que já tinha conta: entra direto na área logada
    if (googleAuth.token && googleAuth.user) {
      sessionStorage.removeItem(GOOGLE_RETRY_KEY)
      localStorage.setItem('token', googleAuth.token)
      localStorage.setItem('user', JSON.stringify(googleAuth.user))
      setUser(googleAuth.user)
      if (hasPaidPlan(googleAuth.user)) {
        navigate('/app', { replace: true })
        return
      }
      // Sem plano pago: segue no funil grátis (interações no chat e depois o plano)
      markFreeFunnel()
      await entrarComConversa(conversa)
      return
    }

    // Usuário novo: cria a conta com os dados do Google e entra de novo pelo Google.
    // O backend cria a conta mas não devolve a sessão; o segundo login com Google devolve.
    if (googleAuth.email) {
      if (sessionStorage.getItem(GOOGLE_RETRY_KEY) === '1') {
        // Já criamos a conta e o Google ainda a trata como nova: não entra em loop
        sessionStorage.removeItem(GOOGLE_RETRY_KEY)
        setStage('register')
        pushAssistant('Sua conta foi criada, mas não consegui entrar automaticamente com o Google. Toque em "Entrar com Google" de novo.')
        return
      }
      setBusy(true)
      const nome = googleAuth.nome || googleAuth.email.split('@')[0]
      try {
        await api.post('/auth/register-master', {
          nome,
          name: nome,
          email: googleAuth.email,
          password: randomPassword(),
          tipo: 'master',
          googleId: googleAuth.googleId || undefined,
          foto: googleAuth.foto || undefined
        })
      } catch (registerError) {
        // 409 = conta já existe: tudo bem, segue para o login com Google
        if (registerError.response?.status !== 409) {
          setBusy(false)
          setStage('register')
          const message = registerError.response?.data?.message
          pushAssistant(`Não consegui criar sua conta com o Google${message ? `: ${message}` : ''}. Tente de novo ou cadastre com e-mail.`)
          return
        }
      }
      markFreeFunnel()
      sessionStorage.setItem(GOOGLE_RETRY_KEY, '1')
      pushAviso('Conta criada! Entrando com o Google…')
      handleGoogleStart(conversa)
      return
    }

    setStage('register')
  }

  const handleRegistered = () => {
    // Conta criada e sessão já salva (token + user): leva a pessoa para dentro da plataforma.
    // O ProtectedRoute decide o próximo passo (verificação, assinatura, consultório ou chat).
    sessionStorage.removeItem(CHAT_RESUME_KEY)
    document.body.classList.remove('guest-home-chat-lock')
    document.documentElement.classList.remove('guest-home-chat-lock')
    // Entra na área logada pelo chat: lá continuam as perguntas grátis do dia e depois o plano
    entrarComConversa(messages)
  }

  const handlePaid = async (plan, { precisaEntrar = false } = {}) => {
    setStage('paid')
    setComprar(null)
    if (precisaEntrar) {
      // A compra deu certo, mas a sessão não abriu (o e-mail já tinha conta com outra senha)
      pushAssistant(`Plano ${plan?.name || 'contratado'} ativo! Agora entre com seu e-mail e senha para usar.`)
      setTimeout(() => navigate('/login', { replace: true }), 3000)
      return
    }
    pushAssistant(`Plano ${plan?.name || 'contratado'} ativo. Pode continuar a conversa à vontade.`)
    // Plano pago: atualiza a conta e libera a plataforma completa
    try {
      await refreshUser?.()
    } catch {
      /* segue com os dados atuais */
    }
    setTimeout(() => navigate('/app', { replace: true }), 1800)
  }

  // Abriu pelo botão "Assinar", mas quer conversar antes de decidir
  const conversarAntes = () => {
    setComprar(null)
    setMessages(withWelcome([{ role: 'assistant', content: pickRandomOpener() }]))
    setStage(user ? 'free' : 'guest')
  }

  // Sem nada para enviar, o botão vira a conversa por voz
  const mostraVoz = ['guest', 'free', 'paid'].includes(stage) && !input.trim() && attachedImages.length === 0 && temVoz()
  const canSend = !locked && Boolean(input.trim() || attachedImages.length)

  return (
    <div className={`guest-home-chat ${started || embedded ? 'is-started' : 'is-empty'}${embedded ? ' guest-home-chat--embedded' : ''}`}>
      <div className="guest-home-chat__card">
        <div className="guest-home-chat__messages" ref={listRef}>
          <div className="guest-home-chat__thread">
          <div className="guest-home-chat__hero" aria-hidden={started}>
            <img src={NODON_LOGO_LIGHT_BG} alt="NODON" />
          </div>
          {!started && messages[0] === WELCOME_MESSAGE ? (
            <ul className="guest-home-chat__numeros">
              {NUMEROS.map(([numero, texto]) => (
                <li key={texto}><NumeroSubindo total={numero} /> {texto}</li>
              ))}
            </ul>
          ) : null}
          {messages.map((msg, index) => (
            <div
              key={`${msg.role}-${index}`}
              className={`guest-home-chat__msg guest-home-chat__msg--${msg.role} ${msg.intro ? 'guest-home-chat__msg--intro' : ''}`}
              style={!started ? { animationDelay: `${index * 140}ms` } : undefined}
            >
              {msg.role === 'assistant' ? (
                <img src={NODON_LOGO_LIGHT_BG} alt="" className="guest-home-chat__avatar" />
              ) : null}
              <div className="guest-home-chat__bubble">
                {!msg.content && (msg.typing || busy) ? <TypingDots /> : null}
                {msg.content && msg.role === 'assistant' ? (
                  <div className="guest-home-chat__md">
                    <ReactMarkdown components={markdownComponents}>{msg.content}</ReactMarkdown>
                  </div>
                ) : null}
                {msg.content && msg.role !== 'assistant' ? (
                  <span className="guest-home-chat__plain">{msg.content}</span>
                ) : null}
                {msg.images?.length ? (
                  <div className="guest-home-chat__msg-images">
                    {msg.images.map((src, imgIndex) => (
                      <img key={`${src.slice(0, 24)}-${imgIndex}`} src={src} alt="" />
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          ))}

          {stage === 'register' ? <ChatInlineRegister onSuccess={handleRegistered} onGoogle={handleGoogleStart} prefill={registerPrefill} /> : null}
          {stage === 'paywall' ? (
            <ChatInlineCheckout
              onSuccess={handlePaid}
              inicial={comprar}
              onConversar={comprar ? conversarAntes : undefined}
            />
          ) : null}
          </div>
        </div>

        {stage === 'guest' && !started ? (
          <div className="guest-home-chat__suggestions">
            {SUGGESTIONS.map((item) => (
              <button key={item} type="button" onClick={() => handleSend(item)} disabled={busy}>
                {item}
              </button>
            ))}
          </div>
        ) : null}

        {statusLabel ? <div className="guest-home-chat__status">{statusLabel}</div> : null}

        <form
          className="guest-home-chat__composer"
          onSubmit={(event) => {
            event.preventDefault()
            handleSend()
          }}
        >
          {avisoFoto ? <p className="guest-home-chat__aviso" role="alert">{avisoFoto}</p> : null}
          {attachedImages.length > 0 ? (
            <div className="guest-home-chat__previews">
              {attachedImages.map((img) => (
                <div key={img.id} className="guest-home-chat__preview">
                  <img src={img.data} alt={img.name} />
                  <button
                    type="button"
                    onClick={() => setAttachedImages((prev) => prev.filter((item) => item.id !== img.id))}
                    aria-label="Remover imagem"
                  >
                    <FontAwesomeIcon icon={faTimes} />
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          {gravando ? (
            <GravadorAudio
              maximo={stage === 'guest' ? 90 : 300}
              aoEnviar={(audio) => { setGravando(false); handleSend(undefined, null, audio) }}
              aoCancelar={(aviso) => { setGravando(false); setAvisoFoto(aviso || '') }}
            />
          ) : (
          <div className="guest-home-chat__composer-row">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(event) => {
                processImageFiles(Array.from(event.target.files || []))
                event.target.value = ''
              }}
            />
            <button
              type="button"
              className="guest-home-chat__icon-btn"
              onClick={() => fileInputRef.current?.click()}
              disabled={locked}
              aria-label="Anexar imagem"
            >
              <FontAwesomeIcon icon={faImage} />
            </button>
            <button
              type="button"
              className="guest-home-chat__icon-btn"
              onClick={() => { setAvisoFoto(''); setGravando(true) }}
              disabled={locked || !temVoz()}
              aria-label="Gravar áudio"
              title="Gravar áudio"
            >
              <FontAwesomeIcon icon={faMicrophone} />
            </button>
            <textarea
              rows={1}
              value={input}
              disabled={locked}
              placeholder={
                stage === 'register'
                  ? 'Crie sua conta acima'
                  : stage === 'paywall'
                    ? 'Escolha um plano acima'
                    : 'Digite sua dúvida...'
              }
              onChange={(event) => setInput(event.target.value)}
              onPaste={(event) => {
                const items = event.clipboardData?.items
                if (!items) return
                for (const item of items) {
                  if (item.type.startsWith('image/')) {
                    event.preventDefault()
                    const file = item.getAsFile()
                    if (file) processImageFiles([file])
                    break
                  }
                }
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault()
                  handleSend()
                }
              }}
            />
            {mostraVoz ? (
              <button
                key="voz"
                type="button"
                className="guest-home-chat__voz"
                disabled={locked}
                onClick={() => setPorVoz(true)}
                aria-label="Conversar por voz"
                title="Conversar por voz"
              >
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                  <path d="M4 10v4M9.3 6v12M14.7 8.5v7M20 10.5v3" />
                </svg>
              </button>
            ) : (
              <button key="enviar" type="submit" disabled={!canSend} aria-label="Enviar mensagem">
                <FontAwesomeIcon icon={faArrowUp} />
              </button>
            )}
          </div>
          )}
        </form>
        <p className="guest-home-chat__disclaimer">
          A NODON é uma ferramenta de apoio educacional e informativo. Não substitui consulta,
          diagnóstico, prescrição ou orientação de um profissional de saúde habilitado.
        </p>
      </div>
      {porVoz ? <ConversaVoz aoPerguntar={perguntarPorVoz} aoFechar={() => setPorVoz(false)} /> : null}
    </div>
  )
}
