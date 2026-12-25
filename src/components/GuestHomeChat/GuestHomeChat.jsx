import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import ReactMarkdown from 'react-markdown'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faArrowUp, faImage, faMicrophone, faTimes, faTrash } from '@fortawesome/free-solid-svg-icons'
import ConversaVoz from '../Voz/ConversaVoz'
import { temVoz, tipoDeGravacao } from '../../utils/voz'
import { baixar, erroDe, guardarFotoPronta, pegarLevada, prepararFoto } from '../../utils/galeria'
import { NODON_LOGO_LIGHT_BG } from '../../utils/nodonLogos'
import { useAuth } from '../../context/useAuth'
import ChatInlineRegister from './ChatInlineRegister'
import ChatInlineCheckout from './ChatInlineCheckout'
import api from '../../utils/api'
import {
  FREE_INTERACTION_LIMIT,
  GUEST_QUESTION_LIMIT,
  buildGuestReply,
  hasPaidPlan,
  isFreeFunnelUser,
  markFreeFunnel,
  pickRandomOpener,
  readFreeUses,
  streamAuthenticatedChat,
  writeFreeUses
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

// Primeira mensagem do chat: apresentação da NODON (não vai para o histórico da IA)
const WELCOME_MESSAGE = {
  role: 'assistant',
  intro: true,
  content: '**Estude, revise e tire suas dúvidas com a NODON.**\n\nPergunte por texto, voz ou imagem. Comece agora, é grátis.'
}

const withWelcome = (list) => [WELCOME_MESSAGE, ...list.filter((msg) => !msg.intro)]

// Boas-vindas do chat da plataforma (plano ativo)
const paidWelcome = (user) => ({
  role: 'assistant',
  intro: true,
  content: `**Olá${user?.nome ? `, ${user.nome.split(' ')[0]}` : ''}! Como posso ajudar hoje?**\n\nPergunte por texto, voz ou imagem.`
})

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
  const [guestQuestions, setGuestQuestions] = useState(0)
  const [freeUses, setFreeUses] = useState(0)
  const [busy, setBusy] = useState(false)
  const [conversationId, setConversationId] = useState(null)
  const [attachedImages, setAttachedImages] = useState([])
  const [audioBlob, setAudioBlob] = useState(null)
  const [isRecording, setIsRecording] = useState(false)
  const [avisoFoto, setAvisoFoto] = useState('')
  const [porVoz, setPorVoz] = useState(false)
  const listRef = useRef(null)
  const ocupadoAgora = useRef(false)
  const enviarAgora = useRef(null)
  const startedRef = useRef(false)
  const fileInputRef = useRef(null)
  const mediaRecorderRef = useRef(null)
  const audioChunksRef = useRef([])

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
      setGuestQuestions(resume?.guestQuestions || 0)
      finishGoogleAuth(googleAuth)
      return
    }

    if (embedded && mode === 'paid') {
      // Plataforma com plano ativo: mesmo chat da home, liberado
      setStage('paid')
      setMessages([paidWelcome(user)])
      return
    }

    if (embedded) {
      // Dentro da área logada: boas-vindas de conta nova, sem o texto de visitante
      const used = readFreeUses()
      setFreeUses(used)
      setStage(used >= FREE_INTERACTION_LIMIT ? 'paywall' : 'free')
      const firstName = user?.nome ? `, ${user.nome.split(' ')[0]}` : ''
      setMessages([
        {
          role: 'assistant',
          intro: true,
          content: used >= FREE_INTERACTION_LIMIT
            ? `**Que bom te ver de volta${firstName}!**\n\nSuas interações grátis acabaram. Escolha um plano aqui embaixo para continuar, sem pressa.`
            : `**Conta criada, bem-vindo${firstName}!**\n\nVocê ainda tem ${FREE_INTERACTION_LIMIT - used} interações grátis. Pode perguntar por texto, voz ou imagem.`
        }
      ])
      return
    }

    const opener = pickRandomOpener()
    setMessages(withWelcome([{ role: 'assistant', content: opener }]))

    if (user && hasPaidPlan(user)) {
      setStage('paid')
      return
    }
    if (user && isFreeFunnelUser(user)) {
      const used = readFreeUses()
      setFreeUses(used)
      setStage(used >= FREE_INTERACTION_LIMIT ? 'paywall' : 'free')
    }
  }, [user])

  // Barra lateral da plataforma: ?c=<id> abre uma conversa, ?novo=<n> começa outra
  const [searchParams] = useSearchParams()
  const conversaParam = embedded && mode === 'paid' ? searchParams.get('c') : null
  const novoParam = embedded && mode === 'paid' ? searchParams.get('novo') : null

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
        setMessages(historico.length ? historico : [paidWelcome(user)])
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
    setMessages([paidWelcome(user)])
    setInput('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [novoParam])

  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages, stage, busy])

  // A conversa "começa" na primeira mensagem da pessoa: dispara a animação de entrada
  const started = messages.some((msg) => msg.role === 'user')

  const remainingFree = Math.max(0, FREE_INTERACTION_LIMIT - freeUses)
  const locked = stage === 'register' || stage === 'paywall' || busy

  const statusLabel = useMemo(() => {
    if (stage === 'paid') return 'Plano ativo · chat liberado'
    if (stage === 'free') return `Plano grátis · ${remainingFree} interações restantes`
    if (stage === 'paywall') return 'Teste grátis concluído'
    if (stage === 'register') return 'Crie sua conta grátis para continuar'
    return 'Conversa grátis na home · sem cartão'
  }, [stage, remainingFree])

  const pushAssistant = (content) => {
    setMessages((prev) => [...prev, { role: 'assistant', content }])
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
      onTranscription: (ouvido) => {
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
      if (result.conversationId !== conversationId && embedded) {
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
  }

  const juntarImagens = (novas) => {
    setAttachedImages((prev) => {
      const todas = [...prev, ...novas]
      if (todas.length > MAX_IMAGENS) setAvisoFoto(`Cada mensagem pode ter até ${MAX_IMAGENS} imagens.`)
      return todas.slice(0, MAX_IMAGENS)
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

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      mediaRecorderRef.current = new MediaRecorder(stream, { mimeType: tipoDeGravacao() })
      audioChunksRef.current = []
      mediaRecorderRef.current.ondataavailable = (event) => {
        if (event.data.size > 0) audioChunksRef.current.push(event.data)
      }
      mediaRecorderRef.current.onstop = () => {
        setAudioBlob(new Blob(audioChunksRef.current, { type: (tipoDeGravacao() || 'audio/webm').split(';')[0] }))
        stream.getTracks().forEach((track) => track.stop())
      }
      mediaRecorderRef.current.start()
      setIsRecording(true)
    } catch {
      window.alert('Não foi possível acessar o microfone. Verifique as permissões.')
    }
  }

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop()
      setIsRecording(false)
    }
  }

  const cancelRecording = () => {
    if (mediaRecorderRef.current && isRecording) mediaRecorderRef.current.stop()
    setIsRecording(false)
    setAudioBlob(null)
    audioChunksRef.current = []
  }

  // falada: { audio, aoSom, aoTexto, aoFimDoSom, signal } quando vem da conversa por voz. Aí devolve o que aconteceu.
  const handleSend = async (raw, falada) => {
    const text = falada ? '' : (typeof raw === 'string' ? raw : input).trim()
    const imagesToSend = typeof raw === 'string' ? [] : [...attachedImages]
    const audioToSend = falada ? falada.audio : typeof raw === 'string' ? null : audioBlob
    const hasContent = Boolean(text || imagesToSend.length || audioToSend)
    if (!hasContent || locked || isRecording) return { erro: 'Continue pelo chat.', fecha: true }

    if (stage === 'free' && freeUses >= FREE_INTERACTION_LIMIT) {
      setStage('paywall')
      return { erro: 'Suas interações grátis acabaram.', fecha: true }
    }

    if (!falada) {
      setInput('')
      setAudioBlob(null)
    }
    setAttachedImages([])
    setAvisoFoto('')
    const history = messages.filter((msg) => !msg.intro).map(({ role, content }) => ({ role, content }))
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
      if (stage === 'guest') {
        const nextCount = guestQuestions + 1
        setGuestQuestions(nextCount)
        await new Promise((resolve) => setTimeout(resolve, 450))
        const guestText = text || (audioToSend ? 'áudio enviado' : 'imagem enviada')
        pushAssistant(buildGuestReply(guestText, nextCount))
        if (nextCount >= GUEST_QUESTION_LIMIT) {
          setStage('register')
        }
        return
      }

      await sendAuthenticated(text, history, {
        images: imagesToSend.map((img) => img.data),
        audioBlob: audioToSend,
        voz: falada
      })
      if (imagesToSend.length) guardarNaGaleria(imagesToSend)

      if (stage === 'free') {
        const nextUses = freeUses + 1
        setFreeUses(nextUses)
        writeFreeUses(nextUses)
        if (nextUses >= FREE_INTERACTION_LIMIT) {
          pushAssistant('Foi ótimo conversar com você! Essas foram suas 5 conversas grátis. Quando quiser seguir, é só escolher um plano aqui embaixo, sem pressa.')
          setStage('paywall')
          fecha = true
        }
      }
      return { fecha }
    } catch (error) {
      const mensagem = error.message || 'Não consegui responder agora. Tente de novo em instantes.'
      if (error.codigo === 'sem-fala' && falada) {
        // Só barulho: a conversa por voz pede para repetir, sem deixar rastro no chat
        setMessages((prev) => prev.slice(0, -2))
        setAttachedImages(imagesToSend)
      } else {
        setMessages((prev) => [
          ...(prev[prev.length - 1]?.typing && !prev[prev.length - 1].content ? prev.slice(0, -1) : prev),
          { role: 'assistant', content: mensagem }
        ])
      }
      return { erro: mensagem, codigo: error.codigo }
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

  const handleGoogleStart = () => {
    try {
      const snapshot = messages
        .filter((msg) => !msg.typing)
        .map(({ role, content }) => ({ role, content }))
      sessionStorage.setItem(CHAT_RESUME_KEY, JSON.stringify({ messages: snapshot, guestQuestions }))
    } catch {
      /* sem espaço no storage: segue sem restaurar a conversa */
    }
    sessionStorage.setItem(CHAT_GOOGLE_PENDING_KEY, '1')
    // Cópia com horário no localStorage: sobrevive se o retorno do Google abrir outra aba
    localStorage.setItem(CHAT_GOOGLE_PENDING_KEY, String(Date.now()))
    window.location.href = `${API_BASE_URL}/auth/google`
  }

  const finishGoogleAuth = async (googleAuth) => {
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
      navigate('/app/chat', { replace: true })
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
      writeFreeUses(0)
      sessionStorage.setItem(GOOGLE_RETRY_KEY, '1')
      pushAssistant('Conta criada! Entrando com o Google…')
      handleGoogleStart()
      return
    }

    setStage('register')
  }

  const handleRegistered = () => {
    // Conta criada e sessão já salva (token + user): leva a pessoa para dentro da plataforma.
    // O ProtectedRoute decide o próximo passo (verificação, assinatura, consultório ou chat).
    setFreeUses(0)
    writeFreeUses(0)
    sessionStorage.removeItem(CHAT_RESUME_KEY)
    document.body.classList.remove('guest-home-chat-lock')
    document.documentElement.classList.remove('guest-home-chat-lock')
    // Entra na área logada pelo chat: lá continuam as interações grátis e depois o plano
    navigate('/app/chat', { replace: true })
  }

  const handlePaid = async (plan) => {
    setStage('paid')
    pushAssistant(`Plano ${plan?.name || 'contratado'} ativo. Pode continuar a conversa à vontade.`)
    if (embedded) {
      // Plano pago: atualiza a conta e libera a plataforma completa
      try {
        await refreshUser?.()
      } catch {
        /* segue com os dados atuais */
      }
      setTimeout(() => navigate('/app', { replace: true }), 1800)
    }
  }

  // Sem nada para enviar, o botão vira a conversa por voz (só com conta: a do visitante é uma prévia)
  const mostraVoz = (stage === 'free' || stage === 'paid') && !input.trim() && !audioBlob && !isRecording && attachedImages.length === 0 && temVoz()
  const canSend = !locked && !isRecording && Boolean(input.trim() || audioBlob || attachedImages.length)

  return (
    <div className={`guest-home-chat ${started || embedded ? 'is-started' : 'is-empty'}${embedded ? ' guest-home-chat--embedded' : ''}`}>
      <div className="guest-home-chat__card">
        <div className="guest-home-chat__messages" ref={listRef}>
          <div className="guest-home-chat__thread">
          <div className="guest-home-chat__hero" aria-hidden={started}>
            <img src={NODON_LOGO_LIGHT_BG} alt="NODON" />
          </div>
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
          {stage === 'paywall' ? <ChatInlineCheckout onSuccess={handlePaid} /> : null}
          </div>
        </div>

        {stage === 'guest' && guestQuestions === 0 ? (
          <div className="guest-home-chat__suggestions">
            {SUGGESTIONS.map((item) => (
              <button key={item} type="button" onClick={() => handleSend(item)} disabled={busy}>
                {item}
              </button>
            ))}
          </div>
        ) : null}

        {stage !== 'guest' && !(embedded && stage === 'paid') ? <div className="guest-home-chat__status">{statusLabel}</div> : null}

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

          {audioBlob ? (
            <div className="guest-home-chat__audio-preview">
              <FontAwesomeIcon icon={faMicrophone} />
              <audio controls src={URL.createObjectURL(audioBlob)} />
              <button type="button" onClick={cancelRecording} aria-label="Remover áudio">
                <FontAwesomeIcon icon={faTrash} />
              </button>
            </div>
          ) : null}

          {isRecording ? (
            <div className="guest-home-chat__recording">
              <span>Gravando...</span>
              <button type="button" onClick={stopRecording}>Parar</button>
            </div>
          ) : null}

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
              className={`guest-home-chat__icon-btn ${isRecording ? 'is-recording' : ''}`}
              onClick={isRecording ? stopRecording : startRecording}
              disabled={locked || Boolean(audioBlob)}
              aria-label={isRecording ? 'Parar gravação' : 'Gravar áudio'}
            >
              <FontAwesomeIcon icon={faMicrophone} />
            </button>
            <textarea
              rows={1}
              value={input}
              disabled={locked || isRecording}
              placeholder={
                stage === 'register'
                  ? 'Crie sua conta acima para continuar'
                  : stage === 'paywall'
                    ? 'Escolha um plano acima para continuar'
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
