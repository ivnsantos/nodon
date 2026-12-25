// Som da conversa por voz: ouvir a pessoa até ela parar de falar e tocar a fala da NODON.
const Contexto = () => window.AudioContext || window.webkitAudioContext
export const temVoz = () => Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder && Contexto())
// O iPhone não grava em webm: usa mp4
export const tipoDeGravacao = () => ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((t) => window.MediaRecorder?.isTypeSupported(t))

const PAUSA = 1000 // silêncio que encerra a fala: responde logo, sem cortar uma respirada
const MINIMO = 450 // barulho curto (batida, tosse) não conta como fala
const SEM_NINGUEM = 25_000
const MAXIMO = 90_000
const MEDIR = 350 // primeiro mede o barulho do lugar, para um ar-condicionado não parecer fala

// Devolve { fim: Promise<{ blob } | null>, terminar, cancelar }. null: ninguém falou ou foi cancelado.
export function ouvir(fluxo, ctx, aoNivel) {
  const analisador = ctx.createAnalyser()
  analisador.fftSize = 1024
  const fonte = ctx.createMediaStreamSource(fluxo)
  fonte.connect(analisador)
  const amostras = new Float32Array(analisador.fftSize)
  const tipo = tipoDeGravacao()
  const comeco = performance.now()
  let gravador
  let partes
  let inicioGravacao
  let ruido = 1 // barulho do lugar: só conta como fala o que passa bem dele
  let falouPor = 0
  let ultimaFala = 0
  let antes = comeco
  let entregar
  const fim = new Promise((ok) => { entregar = ok })
  const gravar = () => {
    const g = new MediaRecorder(fluxo, { ...(tipo && { mimeType: tipo }), audioBitsPerSecond: 32_000 })
    const daVez = []
    g.ondataavailable = (e) => e.data.size && daVez.push(e.data)
    g.start()
    gravador = g
    partes = daVez
    inicioGravacao = performance.now()
  }
  let acabou = false
  const parar = (vale) => {
    if (acabou) return
    acabou = true
    clearInterval(relogio)
    fonte.disconnect()
    const g = gravador
    const daVez = partes
    // O servidor espera só "audio/webm" ou "audio/mp4", sem o codec
    g.onstop = () => entregar(vale && daVez.length ? { blob: new Blob(daVez, { type: g.mimeType.split(';')[0] }) } : null)
    if (g.state === 'recording') g.stop()
    else entregar(null)
  }
  gravar()
  const relogio = setInterval(() => {
    const agora = performance.now()
    const passou = agora - antes
    antes = agora
    analisador.getFloatTimeDomainData(amostras)
    const nivel = Math.sqrt(amostras.reduce((s, v) => s + v * v, 0) / amostras.length)
    if (agora - comeco < MEDIR) { if (nivel > 0) ruido = Math.min(ruido, nivel); return }
    if (ruido === 1) ruido = 0.005
    const falando = nivel > Math.max(0.012, ruido * 2.6)
    // Sobe devagar e desce rápido: acompanha um barulho que começou, sem confundir a voz com ruído
    ruido += (nivel - ruido) * (nivel < ruido ? 0.2 : falando ? 0.002 : 0.03)
    aoNivel(Math.min(1, nivel * 7))
    if (falando) { falouPor += passou; ultimaFala = agora }
    else if (falouPor < MINIMO && agora - ultimaFala > 700) falouPor = 0
    if (falouPor >= MINIMO && agora - ultimaFala > PAUSA) return parar(true)
    if (agora - comeco > MAXIMO) return parar(falouPor >= MINIMO)
    if (falouPor === 0) {
      if (agora - comeco > SEM_NINGUEM) return parar(false)
      // Não manda um silêncio comprido junto com a fala
      if (agora - inicioGravacao > 6000 && gravador.state === 'recording') { gravador.stop(); gravar() }
    }
  }, 50)
  return { fim, terminar: () => parar(true), cancelar: () => parar(false) }
}

// Toca os pedaços na ordem em que chegam, sem buraco entre eles.
export function criarTocador(aoNivel) {
  const ctx = new (Contexto())({ sampleRate: 24000 })
  const analisador = ctx.createAnalyser()
  analisador.fftSize = 512
  analisador.connect(ctx.destination)
  const amostras = new Uint8Array(analisador.fftSize)
  const tocando = new Set()
  let proximo = 0
  let comecou = 0 // quando a resposta atual começou a tocar
  let total = 0
  let esperando = []
  const relogio = setInterval(() => {
    if (!tocando.size) return
    analisador.getByteTimeDomainData(amostras)
    aoNivel(Math.min(1, amostras.reduce((m, v) => Math.max(m, Math.abs(v - 128)), 0) / 90))
  }, 30)
  const conferir = () => { if (!tocando.size) { esperando.forEach((ok) => ok()); esperando = [] } }
  return {
    ligar: () => ctx.resume(),
    tocar(base64) {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
      const pcm = new Int16Array(bytes.buffer, 0, bytes.length >> 1)
      if (!pcm.length) return
      const som = ctx.createBuffer(1, pcm.length, 24000)
      const canal = som.getChannelData(0)
      for (let i = 0; i < pcm.length; i++) canal[i] = pcm[i] / 32768
      const f = ctx.createBufferSource()
      f.buffer = som
      f.connect(analisador)
      proximo = Math.max(proximo, ctx.currentTime + 0.1)
      f.start(proximo)
      if (!total) comecou = proximo
      total += som.duration
      proximo += som.duration
      tocando.add(f)
      f.onended = () => { tocando.delete(f); conferir() }
    },
    tempo: () => ({ tocado: total ? Math.min(total, Math.max(0, ctx.currentTime - comecou)) : 0, total }),
    zerar() { total = 0 },
    vazio: () => new Promise((ok) => { esperando.push(ok); conferir() }),
    calar() { for (const f of tocando) { f.onended = null; f.stop() } tocando.clear(); proximo = 0; conferir() },
    fechar() { clearInterval(relogio); this.calar(); ctx.close().catch(() => {}) }
  }
}
