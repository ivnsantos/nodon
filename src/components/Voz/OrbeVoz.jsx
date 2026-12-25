import { useEffect, useRef } from 'react'

// Como a forma se mexe em cada momento da conversa. Um passa para o outro aos poucos, sem salto.
const JEITOS = {
  abrindo: { raio: 0.5, onda: 0.02, voz: 0, ritmo: 0.5, giro: 0.1, cor: 0, vida: 0.5 },
  ouvindo: { raio: 0.56, onda: 0.035, voz: 0.28, ritmo: 0.9, giro: 0.15, cor: 0, vida: 1 },
  pensando: { raio: 0.5, onda: 0.075, voz: 0, ritmo: 2, giro: 1.5, cor: 1, vida: 1 },
  falando: { raio: 0.6, onda: 0.05, voz: 0.34, ritmo: 1.5, giro: 0.35, cor: 0.45, vida: 1 },
  parado: { raio: 0.48, onda: 0.012, voz: 0, ritmo: 0.35, giro: 0.05, cor: 0, vida: 0 }
}
const CAMADAS = [
  { de: [125, 211, 252], para: [167, 139, 250], forca: 0.22, tamanho: 1.22, fase: 0 },
  { de: [56, 189, 248], para: [129, 140, 248], forca: 0.3, tamanho: 1.1, fase: 2.1 },
  { de: [2, 132, 199], para: [79, 70, 229], forca: 0.95, tamanho: 0.96, fase: 4.2 }
]
const PONTOS = 80
const misturar = (a, b, t) => a + (b - a) * t

/** nivel: ref com o volume agora (0 a 1), de quem estiver falando. */
export default function OrbeVoz({ estado, nivel }) {
  const tela = useRef(null)
  const alvo = useRef(JEITOS.abrindo)
  alvo.current = JEITOS[estado]
  const falando = useRef(false)
  falando.current = estado === 'falando' || estado === 'ouvindo'

  useEffect(() => {
    const canvas = tela.current
    const g = canvas.getContext('2d')
    const calmo = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const j = { ...alvo.current }
    let volume = 0
    let tempo = 0
    let giro = 0
    let antes = performance.now()
    let ultimaOnda = 0
    let ondas = []
    let quadro
    let lado = 0

    const medir = () => {
      lado = canvas.clientWidth
      const densidade = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = canvas.height = Math.round(lado * densidade)
      g.setTransform(densidade, 0, 0, densidade, 0, 0)
    }
    medir()
    const tamanho = new ResizeObserver(medir)
    tamanho.observe(canvas)

    const desenhar = (agora) => {
      quadro = requestAnimationFrame(desenhar)
      const dt = Math.min(0.05, (agora - antes) / 1000)
      antes = agora
      // Mesma suavidade em telas de 60 e 120 quadros
      const suave = 1 - Math.exp(-dt * 5)
      for (const k in j) j[k] = misturar(j[k], alvo.current[k], suave)
      const som = falando.current ? nivel.current : 0
      volume = misturar(volume, som, 1 - Math.exp(-dt * (som > volume ? 22 : 6)))
      tempo += dt * j.ritmo * (calmo ? 0.25 : 1) * (1 + volume)
      giro += dt * j.giro * (calmo ? 0.2 : 1)

      const meio = lado / 2
      const base = meio * 0.86
      g.clearRect(0, 0, lado, lado)

      // Ondas que saem do círculo quando a voz sobe
      if (!calmo && volume > 0.22 && agora - ultimaOnda > 420) { ondas.push(0); ultimaOnda = agora }
      ondas = ondas.map((o) => o + dt / 1.5).filter((o) => o < 1)
      for (const o of ondas) {
        g.beginPath()
        g.arc(meio, meio, base * misturar(0.6, 1.12, 1 - (1 - o) ** 2), 0, Math.PI * 2)
        g.strokeStyle = `rgba(14, 165, 233, ${0.35 * (1 - o)})`
        g.lineWidth = 2
        g.stroke()
      }

      for (const c of CAMADAS) {
        const onda = j.onda + volume * j.voz * 0.2
        const raio = base * (j.raio + volume * j.voz * 0.55) * c.tamanho
        g.beginPath()
        for (let i = 0; i <= PONTOS; i++) {
          const a = (i / PONTOS) * Math.PI * 2
          const r = raio * (1 + onda * (
            Math.sin(a * 2 + tempo * 1.3 + c.fase) +
            0.7 * Math.sin(a * 3 - tempo * 1.7 + c.fase * 1.7) +
            0.4 * Math.sin(a * 5 + tempo * 2.3 + c.fase * 0.6)
          ))
          const x = meio + Math.cos(a + giro) * r
          const y = meio + Math.sin(a + giro) * r
          if (i) g.lineTo(x, y)
          else g.moveTo(x, y)
        }
        g.closePath()
        const cinza = 1 - j.vida
        const cor = c.de.map((v, i) => Math.round(misturar(misturar(v, c.para[i], j.cor), 160, cinza * 0.7)))
        const luz = g.createLinearGradient(meio - raio, meio - raio, meio + raio, meio + raio)
        luz.addColorStop(0, `rgba(${cor.map((v) => Math.min(255, v + 70))}, ${c.forca})`)
        luz.addColorStop(1, `rgba(${cor}, ${c.forca})`)
        g.fillStyle = luz
        g.fill()
      }
      canvas.parentElement.style.setProperty('--pulso', (1 + volume * 0.1).toFixed(3))
    }
    quadro = requestAnimationFrame(desenhar)
    return () => {
      cancelAnimationFrame(quadro)
      tamanho.disconnect()
    }
  }, [nivel])

  return <canvas ref={tela} aria-hidden="true" />
}
