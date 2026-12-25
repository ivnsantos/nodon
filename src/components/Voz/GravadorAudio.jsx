import { useEffect, useRef, useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faArrowUp, faTrash } from '@fortawesome/free-solid-svg-icons'
import { tipoDeGravacao } from '../../utils/voz'
import './GravadorAudio.css'

const BARRAS = 48
const CURTO = 600 // toque sem querer

/** Áudio no lugar do campo de texto: já abre gravando, um toque envia. `maximo` em segundos. */
export default function GravadorAudio({ maximo, aoEnviar, aoCancelar }) {
  const [niveis, setNiveis] = useState(() => Array(BARRAS).fill(0))
  const [segundos, setSegundos] = useState(null) // null: abrindo o microfone
  const acoes = useRef({})
  const aoSair = useRef({})
  aoSair.current = { aoEnviar, aoCancelar }

  useEffect(() => {
    let fluxo
    let gravador
    let ctx
    let relogio
    let comeco = 0
    let fechado = false
    const partes = []

    const largar = () => {
      fechado = true
      clearInterval(relogio)
      if (gravador?.state === 'recording') gravador.stop()
      fluxo?.getTracks().forEach((t) => t.stop())
      ctx?.close().catch(() => {})
    }
    acoes.current.enviar = () => {
      if (fechado || !gravador) return
      if (performance.now() - comeco < CURTO) {
        largar()
        aoSair.current.aoCancelar('Áudio muito curto. Toque no microfone, fale e envie.')
        return
      }
      gravador.onstop = () => aoSair.current.aoEnviar(new Blob(partes, { type: gravador.mimeType.split(';')[0] }))
      largar()
    }

    ;(async () => {
      try {
        fluxo = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
        if (fechado) return largar()
        const tipo = tipoDeGravacao()
        gravador = new MediaRecorder(fluxo, { ...(tipo && { mimeType: tipo }), audioBitsPerSecond: 32_000 })
        gravador.ondataavailable = (e) => { if (e.data.size) partes.push(e.data) }
        gravador.start()
        comeco = performance.now()
        setSegundos(0)

        ctx = new (window.AudioContext || window.webkitAudioContext)()
        ctx.resume()
        const analisador = ctx.createAnalyser()
        analisador.fftSize = 1024
        ctx.createMediaStreamSource(fluxo).connect(analisador)
        const amostras = new Float32Array(analisador.fftSize)
        relogio = setInterval(() => {
          analisador.getFloatTimeDomainData(amostras)
          const nivel = Math.sqrt(amostras.reduce((s, v) => s + v * v, 0) / amostras.length)
          setNiveis((antes) => [...antes.slice(1), Math.min(1, nivel * 7)])
          const passou = Math.floor((performance.now() - comeco) / 1000)
          setSegundos(passou)
          if (passou >= maximo) acoes.current.enviar()
        }, 80)
      } catch (e) {
        if (fechado) return
        largar()
        aoSair.current.aoCancelar(e.name === 'NotAllowedError' ? 'O microfone está bloqueado. Libere nas permissões do navegador e tente de novo.'
          : e.name === 'NotFoundError' ? 'Não encontrei um microfone neste aparelho.'
            : 'Não consegui abrir o microfone. Feche outros apps que estejam usando e tente de novo.')
      }
    })()

    const tecla = (e) => {
      if (e.key === 'Escape') aoSair.current.aoCancelar()
      if (e.key === 'Enter') { e.preventDefault(); acoes.current.enviar() }
    }
    window.addEventListener('keydown', tecla)
    return () => {
      window.removeEventListener('keydown', tecla)
      largar()
    }
  }, [maximo])

  const abrindo = segundos === null
  return (
    <div className="gravador" role="group" aria-label="Gravando áudio">
      <button type="button" className="gravador__apagar" onClick={() => aoCancelar()} aria-label="Descartar áudio">
        <FontAwesomeIcon icon={faTrash} />
      </button>
      {abrindo ? <span className="gravador__abrindo">Abrindo o microfone...</span> : (
        <>
          <span className="gravador__tempo"><i />{Math.floor(segundos / 60)}:{String(segundos % 60).padStart(2, '0')}</span>
          <span className="gravador__onda" aria-hidden="true">
            {niveis.map((n, i) => <i key={i} style={{ height: `${Math.max(10, n * 100)}%` }} />)}
          </span>
        </>
      )}
      <button type="button" className="gravador__enviar" onClick={() => acoes.current.enviar()} disabled={abrindo} aria-label="Enviar áudio" autoFocus>
        <FontAwesomeIcon icon={faArrowUp} />
      </button>
    </div>
  )
}
