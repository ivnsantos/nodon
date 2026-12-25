import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faTimes } from '@fortawesome/free-solid-svg-icons'
import { NODON_LOGO_LIGHT_BG } from '../../utils/nodonLogos'
import { criarTocador, ouvir } from '../../utils/voz'
import OrbeVoz from './OrbeVoz'
import './ConversaVoz.css'

const LETRAS_POR_SEGUNDO = 14 // ritmo da fala, até o som inteiro chegar

const FRASES = {
  abrindo: ['Abrindo o microfone...', ''],
  ouvindo: ['Pode falar', 'Estou te ouvindo'],
  pensando: ['Pensando...', 'Só um instante'],
  falando: ['Respondendo', 'Toque no círculo para interromper'],
  parado: ['Pausado', 'Toque no círculo para falar']
}

// Tela cheia: ouve, responde falando e volta a ouvir. Quem manda a pergunta é o próprio chat, então tudo fica escrito lá.
export default function ConversaVoz({ aoPerguntar, aoFechar }) {
  const [estado, setEstado] = useState('abrindo')
  const [legenda, setLegenda] = useState('')
  const [aviso, setAviso] = useState('')
  const [ouvido, setOuvido] = useState('') // o que a pessoa acabou de falar
  const [falado, setFalado] = useState(0) // letras da legenda que já foram ditas
  const nivelAgora = useRef(0)
  const palavraAgora = useRef(null)
  const tocar = useRef(() => {})
  const chat = useRef({})
  chat.current = { aoPerguntar, aoFechar }

  useEffect(() => {
    let fechada = false
    let escuta = null
    let toque = null // resolve quando a pessoa toca no círculo
    let acesa
    let fluxo
    let pedido = null // resposta em andamento
    const nivel = (n) => { nivelAgora.current = n }
    let texto = ''
    let somInteiro = false
    const tocador = criarTocador(nivel)
    const ctx = new (window.AudioContext || window.webkitAudioContext)()
    tocador.ligar()
    ctx.resume()
    // Sinal baixinho de "entendi", com o microfone já fechado
    const sinal = () => {
      navigator.vibrate?.(12)
      const o = ctx.createOscillator()
      const v = ctx.createGain()
      const t = ctx.currentTime
      o.frequency.setValueAtTime(520, t)
      o.frequency.exponentialRampToValueAtTime(780, t + 0.12)
      v.gain.setValueAtTime(0.0001, t)
      v.gain.exponentialRampToValueAtTime(0.05, t + 0.03)
      v.gain.exponentialRampToValueAtTime(0.0001, t + 0.22)
      o.connect(v).connect(ctx.destination)
      o.start(t)
      o.stop(t + 0.24)
    }
    // As palavras acendem junto com a fala
    const acompanhar = setInterval(() => {
      if (!texto) return
      const { tocado, total } = tocador.tempo()
      if (!tocado) return
      const ate = somInteiro && total ? (texto.length * tocado) / total : tocado * LETRAS_POR_SEGUNDO
      setFalado((antes) => Math.max(antes, Math.min(texto.length, Math.round(ate))))
    }, 90)
    const mudar = (e) => { if (!fechada) { setEstado(e); nivel(0) } }
    const esperarToque = () => new Promise((ok) => { toque = ok })
    const pausar = async (motivo = '') => { mudar('parado'); setAviso(motivo); await esperarToque(); toque = null; if (!fechada) setAviso('') }

    tocar.current = () => { if (escuta) escuta.terminar(); else toque?.() }

    const abrirMicrofone = async () => {
      fluxo = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
      if (fechada) fluxo.getTracks().forEach((t) => t.stop())
    }

    const conversa = async () => {
      for (;;) {
        try {
          await abrirMicrofone()
          break
        } catch (e) {
          if (fechada) return
          await pausar(e.name === 'NotAllowedError' ? 'O microfone está bloqueado. Libere nas permissões do navegador e toque no círculo.'
            : e.name === 'NotFoundError' ? 'Não encontrei um microfone neste aparelho.'
              : 'Não consegui abrir o microfone. Feche outros apps que estejam usando e toque no círculo.')
          if (fechada) return
        }
      }
      while (!fechada) {
        if (document.hidden) await pausar()
        if (fechada) return
        if (fluxo.getTracks().some((t) => t.readyState === 'ended')) await abrirMicrofone()
        fluxo.getTracks().forEach((t) => { t.enabled = true })
        mudar('ouvindo')
        escuta = ouvir(fluxo, ctx, nivel)
        const gravado = await escuta.fim
        escuta = null
        fluxo.getTracks().forEach((t) => { t.enabled = false }) // não ouve a própria voz
        if (fechada) return
        if (!gravado) { await pausar(); continue }

        let falando = false
        let calado = false
        mudar('pensando')
        sinal()
        texto = ''
        somInteiro = false
        tocador.zerar()
        setLegenda('')
        setOuvido('')
        setFalado(0)
        pedido = new AbortController()
        const { signal } = pedido
        const interrompeu = esperarToque().then(() => { calado = true; tocador.calar(); pedido?.abort(); return 'interrompeu' })
        const r = await chat.current.aoPerguntar(gravado.blob, {
          signal,
          aoSom: (s) => {
            if (calado || fechada) return
            if (!falando) { falando = true; mudar('falando') }
            tocador.tocar(s)
          },
          aoOuvir: (t) => { if (!fechada) setOuvido(t) },
          aoTexto: (t) => { if (fechada) return; texto = (t.replace(/^\s*\|.*$/gm, '').replace(/[*_`#]/g, '').replace(/\n{2,}/g, '\n').trim()); setLegenda(texto) }
        })
        if (fechada) return
        if (r.erro) {
          toque = null
          if (r.codigo === 'sem-fala') { setAviso('Não ouvi bem. Pode repetir?'); continue }
          if (r.fecha) return chat.current.aoFechar()
          await pausar(r.erro)
          continue
        }
        setAviso('')
        const acabou = r.som.then(async (ok) => { somInteiro = ok; await tocador.vazio(); return ok })
        const falou = await Promise.race([acabou, interrompeu])
        toque = null
        pedido = null
        if (fechada) return
        // Acabaram as interações grátis: a pessoa precisa ver o chat
        if (r.fecha) return chat.current.aoFechar()
        if (falou === false) await pausar('A voz falhou agora. A resposta está escrita no chat.')
      }
    }

    conversa().catch((e) => {
      console.error('Conversa por voz:', e)
      if (!fechada) { mudar('parado'); setAviso('A conversa por voz parou. Saia e abra de novo.') }
    })
    const acender = () => navigator.wakeLock?.request('screen').then((t) => { if (fechada) t.release(); else acesa = t }, () => {})
    acender()
    // Saiu do app: não fica ouvindo escondido
    const visivel = () => { if (document.hidden) escuta?.cancelar(); else acender() }
    const esc = (e) => { if (e.key === 'Escape') chat.current.aoFechar() }
    document.addEventListener('visibilitychange', visivel)
    window.addEventListener('keydown', esc)
    return () => {
      fechada = true
      clearInterval(acompanhar)
      document.removeEventListener('visibilitychange', visivel)
      window.removeEventListener('keydown', esc)
      escuta?.cancelar()
      toque?.()
      pedido?.abort()
      fluxo?.getTracks().forEach((t) => t.stop())
      tocador.fechar()
      ctx.close().catch(() => {})
      acesa?.release().catch(() => {})
    }
  }, [])

  // Mantém a palavra dita no meio da legenda
  useEffect(() => {
    const p = palavraAgora.current
    const caixa = p?.closest('.conversa-voz__texto')
    if (caixa) caixa.scrollTo({ top: p.offsetTop - caixa.offsetTop - caixa.clientHeight / 2, behavior: 'smooth' })
  }, [falado])

  const [titulo, dica] = FRASES[estado]
  // Depois da última palavra dita, nunca no meio dela
  const corte = falado >= legenda.length ? legenda.length : Math.max(0, legenda.lastIndexOf(' ', falado) + 1)
  return createPortal(
    <div className="conversa-voz" role="dialog" aria-modal="true" aria-label="Conversa por voz">
      <button type="button" className="conversa-voz__fechar" onClick={aoFechar} autoFocus><FontAwesomeIcon icon={faTimes} /> Sair</button>
      <button
        type="button"
        className={`conversa-voz__orbe conversa-voz__orbe--${estado}`}
        onClick={() => tocar.current()}
        disabled={estado === 'abrindo' || estado === 'pensando'}
        aria-label={{ ouvindo: 'Terminei de falar', falando: 'Interromper', parado: 'Voltar a falar' }[estado] ?? titulo}
      >
        <OrbeVoz estado={estado} nivel={nivelAgora} />
        <span><img src={NODON_LOGO_LIGHT_BG} alt="" /></span>
      </button>
      <p className="conversa-voz__estado" key={estado} role="status"><strong>{titulo}</strong><span>{dica}</span></p>
      <div className="conversa-voz__texto">
        {aviso ? <p className="conversa-voz__aviso" role="alert">{aviso}</p> : null}
        {ouvido && estado !== 'ouvindo' ? <p className="conversa-voz__ouvido">“{ouvido}”</p> : null}
        {legenda ? <p className="conversa-voz__legenda">{legenda.slice(0, corte)}<span ref={palavraAgora} /><em>{legenda.slice(corte)}</em></p> : null}
      </div>
      <div className="conversa-voz__acao">{estado === 'ouvindo' ? <button type="button" onClick={() => tocar.current()}>Terminei de falar</button> : null}</div>
      <p className="conversa-voz__rodape">Voz gerada por IA. A conversa fica escrita no chat. Não substitui a orientação de um profissional de saúde.</p>
    </div>,
    document.body
  )
}
