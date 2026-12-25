export const GUEST_QUESTION_LIMIT = 2
export const FREE_INTERACTION_LIMIT = 5

export const FREE_FUNNEL_KEY = 'nodon_free_funnel'
export const FREE_USES_KEY = 'nodon_free_uses'

export const GUEST_OPENERS = [
  'Olá! Você será um futuro médico, enfermeiro ou dentista?',
  'Oi! Qual é a sua área: medicina, enfermagem, odontologia ou outra formação da saúde?',
  'Olá! Você está na faculdade de medicina, enfermagem, odontologia, farmácia ou já atua na área?',
  'Que bom te ver por aqui. Você é estudante de medicina, enfermagem, odontologia ou de outro curso da saúde?',
  'Olá! Você veio tirar uma dúvida de medicina, enfermagem, odontologia, fisioterapia ou nutrição?',
  'Oi! Me conta: você será médico, enfermeiro, dentista, farmacêutico ou outro profissional da saúde?'
]

export const pickRandomOpener = () =>
  GUEST_OPENERS[Math.floor(Math.random() * GUEST_OPENERS.length)]

export const readFreeUses = () => {
  const raw = Number(localStorage.getItem(FREE_USES_KEY) || 0)
  return Number.isFinite(raw) ? Math.max(0, raw) : 0
}

export const writeFreeUses = (value) => {
  localStorage.setItem(FREE_USES_KEY, String(Math.max(0, value)))
}

export const markFreeFunnel = () => {
  localStorage.setItem(FREE_FUNNEL_KEY, '1')
}

export const clearFreeFunnel = () => {
  localStorage.removeItem(FREE_FUNNEL_KEY)
  localStorage.removeItem(FREE_USES_KEY)
}

export const isFreeFunnelUser = (user) => {
  if (localStorage.getItem(FREE_FUNNEL_KEY) === '1') return true
  const status = String(user?.assinatura?.status || '').toUpperCase()
  const planoId = user?.assinatura?.planoId || user?.planoId || user?.assinatura?.plano?.id
  if (status === 'ACTIVE' && planoId) return false
  return Boolean(user?.id)
}

// Conta criada pelo chat da home e ainda sem plano pago: usa o chat grátis da área logada
export const isFreeTrialUser = (user) =>
  Boolean(user?.id) && localStorage.getItem(FREE_FUNNEL_KEY) === '1' && !hasPaidPlanStatus(user)

const hasPaidPlanStatus = (user) => {
  const status = String(user?.assinatura?.status || '').toUpperCase()
  const planoId = user?.assinatura?.planoId || user?.planoId || user?.assinatura?.plano?.id
  return status === 'ACTIVE' && Boolean(planoId)
}

export const hasPaidPlan = (user) => {
  const status = String(user?.assinatura?.status || '').toUpperCase()
  const planoId = user?.assinatura?.planoId || user?.planoId || user?.assinatura?.plano?.id
  return status === 'ACTIVE' && Boolean(planoId) && localStorage.getItem(FREE_FUNNEL_KEY) !== '1'
}

const PROFESSION_RE =
  /(medic|enferm|dentist|odont|farm[aá]c|fisio|nutri|fono|psico|biomed|veterin|estudante|resid[eê]ncia)/i

export const buildGuestReply = (userText, questionIndex) => {
  const text = userText.trim()
  const mentionsArea = PROFESSION_RE.test(text)

  if (questionIndex === 1) {
    if (mentionsArea) {
      return `Perfeito. Dá para perceber que você vive a área da saúde de perto. Pode perguntar à vontade — aqui na home a conversa é grátis. Qual dúvida você quer tirar agora?`
    }
    return `Entendi. A NODON acompanha estudantes e profissionais de toda a saúde. Pode perguntar à vontade — aqui na home é grátis. Qual dúvida você quer tirar agora?`
  }

  const short = text.length > 140 ? `${text.slice(0, 140)}…` : text
  return `Boa pergunta. Sobre “${short}”, o caminho mais seguro é organizar o raciocínio: contexto, sinais principais, hipóteses e o que ainda falta confirmar. Posso aprofundar isso com você.

Para continuar de graça, crie sua conta gratuita. O plano inicial libera mais 5 interações no chat, sem cartão.`
}

const blobToBase64 = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })

export const streamAuthenticatedChat = async ({
  message,
  history,
  conversationId,
  images,
  audioBlob,
  onChunk,
  clienteMasterId,
  masterHeader = true,
  voz, // { aoSom, aoFimDoSom, signal }: a resposta também vem falada
  onTranscription
}) => {
  const token = localStorage.getItem('token')
  if (!token) throw new Error('Faça login para continuar a conversa.')

  const userStr = localStorage.getItem('user')
  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json'
  }

  try {
    const user = userStr ? JSON.parse(userStr) : null
    if (user?.id && masterHeader) headers['X-Cliente-Master-Id'] = user.id
    if (!clienteMasterId && user?.id) clienteMasterId = user.id
  } catch {
    /* ignore */
  }

  const payload = {
    clienteMasterId,
    history: history?.length ? history : undefined,
    conversationId: conversationId || undefined
  }

  if (message?.trim()) payload.message = message.trim()
  if (images?.length) payload.images = images
  if (audioBlob) payload.audio = await blobToBase64(audioBlob)
  if (voz) payload.voz = true

  const baseURL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api'
  const response = await fetch(`${baseURL}/chat/stream`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload)
  })

  if (!response.ok) {
    throw new Error(`Não foi possível responder agora (${response.status}).`)
  }

  const reader = response.body?.getReader()
  if (!reader) throw new Error('Resposta do chat indisponível.')

  const decoder = new TextDecoder()
  let buffer = ''
  let chatText = ''
  let nextConversationId = conversationId || null
  let aoTerminarTexto
  let somOk = false

  const ler = async () => {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n\n')
      buffer = lines.pop() || ''

      for (const line of lines) {
        if (!line.trim()) continue
        const dataLine = line.startsWith('data: ') ? line.slice(6) : line
        try {
          const data = JSON.parse(dataLine)
          if (data.conversationId) nextConversationId = data.conversationId
          if (data.type === 'chunk' && data.content) {
            chatText += data.content
            onChunk?.(chatText)
          } else if (data.type === 'som') {
            voz?.aoSom(data.audio)
          } else if (data.type === 'som-fim') {
            somOk = data.ok
          } else if (data.type === 'transcription') {
            onTranscription?.(data.content)
          } else if (data.type === 'done') {
            if (data.response) chatText = data.response
            onChunk?.(chatText)
            aoTerminarTexto?.()
          } else if (data.type === 'error') {
            throw Object.assign(new Error(data.message || 'Erro ao processar resposta'), { codigo: data.code })
          } else if (data.response) {
            chatText = data.response
            onChunk?.(chatText)
          }
        } catch (error) {
          if (error instanceof SyntaxError) continue
          throw error
        }
      }
    }
  }

  if (voz) {
    // O texto acaba antes da fala: devolve a resposta já e deixa o som chegando
    let escrito = false
    const parar = () => { if (escrito) reader.cancel().catch(() => {}) }
    voz.signal?.addEventListener('abort', parar)
    const leitura = ler()
    leitura.then(() => voz.aoFimDoSom(somOk), () => voz.aoFimDoSom(false))
    await Promise.race([leitura, new Promise((ok) => { aoTerminarTexto = ok })])
    escrito = true
    if (voz.signal?.aborted) parar()
  } else {
    await ler()
  }

  return { text: chatText || 'Recebi sua mensagem. Pode detalhar um pouco mais?', conversationId: nextConversationId }
}
