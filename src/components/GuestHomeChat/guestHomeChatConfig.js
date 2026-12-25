// Quantas perguntas grátis cada um tem quem decide é o servidor (nodon-back/src/chat/uso-gratis.service.ts)
export const FREE_FUNNEL_KEY = 'nodon_free_funnel'
const VISITANTE_KEY = 'nodon_visitante'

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

/** Código deste navegador, para o servidor contar as perguntas de quem ainda não tem conta. */
export const idVisitante = () => {
  let id = localStorage.getItem(VISITANTE_KEY)
  if (!id) {
    const b = window.crypto.getRandomValues(new Uint8Array(16))
    b[6] = (b[6] & 0x0f) | 0x40
    b[8] = (b[8] & 0x3f) | 0x80
    id = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
    localStorage.setItem(VISITANTE_KEY, id)
  }
  return id
}

export const markFreeFunnel = () => {
  localStorage.setItem(FREE_FUNNEL_KEY, '1')
}

export const clearFreeFunnel = () => {
  localStorage.removeItem(FREE_FUNNEL_KEY)
}

// Assinatura ativa
export const hasPaidPlan = (user) => {
  const status = String(user?.assinatura?.status || '').toUpperCase()
  const planoId = user?.assinatura?.planoId || user?.planoId || user?.assinatura?.plano?.id
  return status === 'ACTIVE' && Boolean(planoId)
}

// Conta sem plano: usa as perguntas grátis do dia e compra dentro do chat.
// A marca do funil vale para quem acabou de se cadastrar; quem volta e faz login vem com assinatura null.
export const isFreeTrialUser = (user) =>
  Boolean(user?.id) && !hasPaidPlan(user) &&
  (localStorage.getItem(FREE_FUNNEL_KEY) === '1' || (user.tipo === 'master' && user.assinatura === null))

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
  visitante = false, // sem conta: poucas perguntas, e nada fica salvo
  onTranscription
}) => {
  const token = localStorage.getItem('token')
  if (!token && !visitante) throw new Error('Faça login para continuar a conversa.')

  const userStr = localStorage.getItem('user')
  const headers = {
    ...(!visitante && { Authorization: `Bearer ${token}` }),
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
    ...(visitante ? { visitante: idVisitante() } : { clienteMasterId, conversationId: conversationId || undefined }),
    history: history?.length ? history : undefined
  }

  if (message?.trim()) payload.message = message.trim()
  if (images?.length) payload.images = images
  if (audioBlob) payload.audio = await blobToBase64(audioBlob)
  if (voz) payload.voz = true

  const baseURL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api'
  const response = await fetch(`${baseURL}/chat/${visitante ? 'visitante' : 'stream'}`, {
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
  let estagio // onde a pessoa ficou no período grátis depois desta pergunta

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
            estagio = data.estagio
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

  return { text: chatText || 'Recebi sua mensagem. Pode detalhar um pouco mais?', conversationId: nextConversationId, estagio }
}
