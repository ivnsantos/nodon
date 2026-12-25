import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faCloudArrowUp, faComments, faDownload, faFileExcel, faFileLines, faFilePdf, faFileWord, faFolder, faFolderPlus, faImages, faPen, faShareNodes, faTimes, faTrash
} from '@fortawesome/free-solid-svg-icons'
import api from '../utils/api'
import { ACEITA, baixarArquivo, dadosDe, dataHora, ehFoto, erroDe, extensao, guardar, guardarFoto, levarAoChat, salvarNoAparelho } from '../utils/galeria'
import { FotoInteira, Miniatura } from '../components/Foto'
import './Galeria.css'

const ICONES = { pdf: faFilePdf, docx: faFileWord, xlsx: faFileExcel }
const tamanho = (b) => (b < 1e6 ? `${Math.max(b && 1, Math.round(b / 1024))} KB` : `${(b / 1048576).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`)
const Icone = ({ nome }) => <span className="galeria__icone"><FontAwesomeIcon icon={ICONES[extensao(nome)] ?? faFileLines} /></span>

export default function Galeria() {
  const navigate = useNavigate()
  const [dados, setDados] = useState(null)
  const [erro, setErro] = useState('')
  const [filtro, setFiltro] = useState('tudo')
  const [enviando, setEnviando] = useState(0)
  const [aberto, setAberto] = useState(null)
  const [conteudo, setConteudo] = useState(null) // foto aberta, já baixada
  const [album, setAlbum] = useState(null) // id do álbum aberto
  const [nomeando, setNomeando] = useState(null) // { id?, nome }: álbum sendo criado ou renomeado
  const entrada = useRef(null)
  const janela = useRef(null)

  const carregar = () => api.get('/galeria').then((r) => setDados(dadosDe(r))).catch((e) => setErro(erroDe(e, 'Não consegui abrir a galeria. Tente de novo.')))
  useEffect(() => { carregar() }, [])
  useEffect(() => { if (aberto && !janela.current.open) janela.current.showModal() }, [aberto])

  const abrir = (item) => { setConteudo(null); setAberto(item) }

  const enviar = async (arquivos) => {
    setErro('')
    setEnviando((n) => n + arquivos.length)
    for (const a of arquivos) {
      try {
        if (ehFoto(a)) await guardarFoto(a, album)
        else if (ACEITA.split(',').includes(`.${extensao(a.name)}`)) await guardar(a, a.name.length > 120 ? `${a.name.slice(0, 100)}.${extensao(a.name)}` : a.name, undefined, album)
        else throw new Error(`"${a.name}": envie foto, PDF, Word (.docx), Excel (.xlsx) ou texto.`)
        await carregar()
      } catch (e) { setErro(erroDe(e, 'Não consegui enviar. Tente de novo.')) }
      setEnviando((n) => n - 1)
    }
  }

  const falhouNaJanela = (e) => { janela.current.close(); setErro(erroDe(e)) }

  const apagar = async (item) => {
    if (!window.confirm(`Apagar "${item.nome}" da galeria?${item.tipo === 'foto' ? ' Ela também sai das anotações.' : ''} Não dá para desfazer.`)) return
    try {
      await api.delete(`/galeria/${item.id}`)
      janela.current.close()
      carregar()
    } catch (e) { falhouNaJanela(e) }
  }

  const pegar = async (item) => (conteudo ? new File([conteudo], item.nome, { type: item.mime }) : baixarArquivo(item))
  const baixarItem = async (item) => { try { salvarNoAparelho(await pegar(item)) } catch (e) { falhouNaJanela(e) } }
  const compartilhar = async (item) => {
    try {
      const arquivo = await pegar(item)
      try {
        await navigator.share({ files: [arquivo] })
      } catch (e) {
        if (e.name !== 'AbortError') salvarNoAparelho(arquivo) // o aparelho não deixou compartilhar: entrega o arquivo
      }
    } catch (e) { falhouNaJanela(e) }
  }
  const podeCompartilhar = (item) => Boolean(navigator.canShare?.({ files: [new File([''], item.nome, { type: item.mime })] }))

  const perguntar = (item) => { levarAoChat(item); navigate(`/app/chat?novo=${Date.now()}`) }

  const salvarAlbum = async (e) => {
    e.preventDefault()
    setErro('')
    try {
      const a = dadosDe(nomeando.id ? await api.patch(`/galeria/albuns/${nomeando.id}`, { nome: nomeando.nome }) : await api.post('/galeria/albuns', { nome: nomeando.nome }))
      await carregar()
      setNomeando(null)
      setAlbum(a.id)
    } catch (err) { setErro(erroDe(err)) }
  }
  const apagarAlbum = async () => {
    if (!window.confirm(`Apagar o álbum "${atual.nome}"? As fotos e os arquivos continuam na galeria.`)) return
    try {
      await api.delete(`/galeria/albuns/${atual.id}`)
      setAlbum(null)
      await carregar()
    } catch (e) { setErro(erroDe(e)) }
  }
  const mover = async (item, albumId) => {
    try {
      setAberto(dadosDe(await api.patch(`/galeria/${item.id}`, { albumId: albumId || null })))
      await carregar()
    } catch (e) { falhouNaJanela(e) }
  }

  const albuns = dados?.albuns ?? []
  const atual = albuns.find((a) => a.id === album)
  const doAlbum = (dados?.itens ?? []).filter((i) => !atual || i.albumId === atual.id)
  const itens = doAlbum.filter((i) => filtro === 'tudo' || i.tipo === filtro)

  return (
    <div className="galeria" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (e.dataTransfer.files.length) enviar([...e.dataTransfer.files]) }}>
      <input ref={entrada} type="file" multiple hidden accept={`image/*,${ACEITA}`} onChange={(e) => { enviar([...e.target.files]); e.target.value = '' }} />
      <div className="galeria__topo">
        <div className="galeria__titulo">
          <FontAwesomeIcon icon={faImages} />
          <div><h1>Galeria</h1><p>{dados ? `${tamanho(dados.usado)} de ${tamanho(dados.espaco)} usados` : 'Suas fotos e arquivos'}</p></div>
        </div>
        <button type="button" className="galeria__botao" onClick={() => entrada.current.click()} disabled={enviando > 0 || !dados}>
          <FontAwesomeIcon icon={faCloudArrowUp} /> {enviando ? `Enviando ${enviando}...` : atual ? `Enviar para ${atual.nome}` : 'Enviar foto ou arquivo'}
        </button>
      </div>
      {erro ? <p className="galeria__erro" role="alert">{erro} {dados ? null : <button type="button" className="galeria__link" onClick={() => { setErro(''); carregar() }}>Tentar de novo</button>}</p> : null}
      {dados ? (
        <div className="galeria__albuns" role="group" aria-label="Álbuns">
          <button type="button" aria-pressed={!atual} onClick={() => setAlbum(null)}><FontAwesomeIcon icon={faFolder} /><span>Tudo</span><small>{dados.itens.length}</small></button>
          {albuns.map((a) => {
            const dele = dados.itens.filter((i) => i.albumId === a.id)
            const capa = dele.find((i) => i.tipo === 'foto')
            return (
              <button key={a.id} type="button" aria-pressed={album === a.id} onClick={() => setAlbum(a.id)}>
                {capa ? <Miniatura key={capa.id} id={capa.id} /> : <FontAwesomeIcon icon={faFolder} />}<span>{a.nome}</span><small>{dele.length}</small>
              </button>
            )
          })}
          <button type="button" className="galeria__novo" onClick={() => setNomeando({ nome: '' })}><FontAwesomeIcon icon={faFolderPlus} /><span>Novo álbum</span></button>
        </div>
      ) : null}
      {nomeando ? (
        <form className="galeria__nomear" onSubmit={salvarAlbum}>
          <input value={nomeando.nome} maxLength={60} autoFocus required aria-label="Nome do álbum" placeholder="Ex.: Anatomia, Radiografias" onChange={(e) => setNomeando({ ...nomeando, nome: e.target.value })} />
          <button className="galeria__botao">{nomeando.id ? 'Salvar' : 'Criar álbum'}</button>
          <button type="button" className="galeria__botao galeria__botao--claro" onClick={() => setNomeando(null)}>Cancelar</button>
        </form>
      ) : atual ? (
        <div className="galeria__album-atual">
          <h2>{atual.nome}</h2>
          <button type="button" className="galeria__link" onClick={() => setNomeando(atual)}><FontAwesomeIcon icon={faPen} /> Renomear</button>
          <button type="button" className="galeria__link" onClick={apagarAlbum}><FontAwesomeIcon icon={faTrash} /> Apagar álbum</button>
        </div>
      ) : null}
      {doAlbum.length ? (
        <div className="galeria__filtros" role="group" aria-label="Filtrar">
          {[['tudo', 'Tudo'], ['foto', 'Fotos'], ['arquivo', 'Arquivos']].map(([v, n]) => <button key={v} type="button" aria-pressed={filtro === v} onClick={() => setFiltro(v)}>{n}</button>)}
        </div>
      ) : null}
      {!dados && !erro ? <p className="galeria__vazia">Carregando...</p> : null}
      {dados && !itens.length ? (
        <p className="galeria__vazia">{doAlbum.length ? 'Nada deste tipo por aqui.' : atual ? 'Este álbum está vazio. Toque no botão de enviar para colocar algo aqui, ou abra um item da galeria e escolha este álbum.' : 'Sua galeria está vazia. As fotos que você mandar no chat aparecem aqui, e você também pode enviar fotos e arquivos direto.'}</p>
      ) : null}
      <div className="galeria__grade">
        {itens.map((i) => (
          <button key={i.id} type="button" className="galeria__item" onClick={() => abrir(i)}>
            {i.tipo === 'foto' ? <Miniatura id={i.id} /> : <Icone nome={i.nome} />}
            <span className="galeria__nome">{i.nome}</span>
            <small>{dataHora(i.createdAt)}</small>
          </button>
        ))}
      </div>
      <dialog ref={janela} className="galeria__janela" aria-label={aberto?.nome} onClose={() => { setAberto(null); setConteudo(null) }} onClick={(e) => e.target === janela.current && janela.current.close()}>
        {aberto ? (
          <div>
            <header><strong>{aberto.nome}</strong><button type="button" onClick={() => janela.current.close()} aria-label="Fechar"><FontAwesomeIcon icon={faTimes} /></button></header>
            {aberto.tipo === 'foto' ? <div className="galeria__foto"><FotoInteira id={aberto.id} alt={aberto.nome} aoAbrir={setConteudo} /></div> : <Icone nome={aberto.nome} />}
            <p>{dataHora(aberto.createdAt)} · {tamanho(aberto.tamanho)}</p>
            {albuns.length ? (
              <label className="galeria__mover">Álbum
                <select value={aberto.albumId ?? ''} onChange={(e) => mover(aberto, e.target.value)}>
                  <option value="">Sem álbum</option>
                  {albuns.map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}
                </select>
              </label>
            ) : null}
            {aberto.tipo === 'foto' ? <button type="button" className="galeria__botao" onClick={() => perguntar(aberto)}><FontAwesomeIcon icon={faComments} /> Perguntar à NODON</button> : null}
            <div className="galeria__acoes">
              {podeCompartilhar(aberto) ? <button type="button" className="galeria__botao galeria__botao--claro" onClick={() => compartilhar(aberto)}><FontAwesomeIcon icon={faShareNodes} /> Compartilhar</button> : null}
              <button type="button" className="galeria__botao galeria__botao--claro" onClick={() => baixarItem(aberto)}><FontAwesomeIcon icon={faDownload} /> Baixar</button>
              <button type="button" className="galeria__botao galeria__botao--claro" onClick={() => apagar(aberto)}><FontAwesomeIcon icon={faTrash} /> Apagar</button>
            </div>
          </div>
        ) : null}
      </dialog>
    </div>
  )
}
