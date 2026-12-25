import { useEffect, useRef, useState } from 'react'
import { baixar, miniatura } from '../utils/galeria'

// Miniatura de uma foto guardada. As fotos são privadas: vêm pela API, com o login, e só quando aparecem na tela.
export function Miniatura({ id, origem, alt = '' }) {
  const [src, setSrc] = useState(null)
  const [falhou, setFalhou] = useState(false)
  const img = useRef(null)
  useEffect(() => {
    let vivo = true
    const vigia = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return
      vigia.disconnect()
      miniatura(id, origem).then((s) => vivo && (s ? setSrc(s) : setFalhou(true)))
    }, { rootMargin: '300px' })
    vigia.observe(img.current)
    return () => { vivo = false; vigia.disconnect() }
  }, [id, origem])
  return <span ref={img} className={`foto-mini ${src || falhou ? '' : 'foto-mini--carregando'}`}>{src ? <img src={src} alt={alt} /> : falhou ? <small>Não abriu</small> : null}</span>
}

/** Foto inteira: mostra a miniatura enquanto a grande chega. aoAbrir recebe o conteúdo, para baixar sem pedir de novo. */
export function FotoInteira({ id, origem, alt, aoAbrir }) {
  const [src, setSrc] = useState(null)
  const [erro, setErro] = useState('')
  const avisar = useRef(aoAbrir)
  avisar.current = aoAbrir
  useEffect(() => {
    let vivo = true
    let url
    setSrc(null)
    setErro('')
    miniatura(id, origem).then((m) => vivo && m && setSrc((s) => s ?? m))
    baixar(id, origem).then((b) => {
      if (!vivo) return
      url = URL.createObjectURL(b)
      setSrc(url)
      avisar.current?.(b)
    }, (e) => vivo && setErro(e.message))
    return () => { vivo = false; if (url) URL.revokeObjectURL(url) }
  }, [id, origem])
  return <>{src ? <img src={src} alt={alt} /> : null}{erro ? <p role="alert">{erro}</p> : null}</>
}
