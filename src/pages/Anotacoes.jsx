import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import DOMPurify from 'dompurify'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faArrowLeft, faPlus, faTrash, faEdit, faStickyNote, faCamera, faFolder, faFolderPlus, faChevronLeft, faChevronRight, faTimes,
  faBold, faItalic, faUnderline, faListUl, faListOl,
  faAlignLeft, faAlignCenter, faAlignRight, faUndo, faRedo,
  faSpinner
} from '@fortawesome/free-solid-svg-icons'
import api from '../utils/api'
import { dadosDe, dataHora, erroDe, guardarFoto } from '../utils/galeria'
import { FotoInteira, Miniatura } from '../components/Foto'
import { useAuth } from '../context/useAuth'
import useAlert from '../hooks/useAlert'
import AlertModal from '../components/AlertModal'
import './Galeria.css'
import './Anotacoes.css'

const CORES = [['Amarelo', '#FFE082'], ['Verde', '#C5E1A5'], ['Laranja', '#FFCCBC'], ['Roxo', '#B39DDB'], ['Azul', '#90CAF9'], ['Rosa', '#F8BBD0'], ['Ciano', '#80DEEA'], ['Bege', '#D7CCC8']]
const CATEGORIAS = ['Lembrete', 'Estudo', 'Paciente', 'Material', 'Curso', 'Protocolo', 'Outro']
const FERRAMENTAS = [
  ['bold', faBold, 'Negrito'], ['italic', faItalic, 'Itálico'], ['underline', faUnderline, 'Sublinhado'], null,
  ['insertUnorderedList', faListUl, 'Lista com marcadores'], ['insertOrderedList', faListOl, 'Lista numerada'], null,
  ['justifyLeft', faAlignLeft, 'Alinhar à esquerda'], ['justifyCenter', faAlignCenter, 'Centralizar'], ['justifyRight', faAlignRight, 'Alinhar à direita'], null,
  ['undo', faUndo, 'Desfazer'], ['redo', faRedo, 'Refazer']
]
const MAX_FOTOS = 12
const NOVA = { titulo: '', categoria: 'Lembrete', cor: '#FFE082', conteudo: '', conteudoHTML: '', pastaId: null, fotos: [] }

// O texto colado, ou escrito por um colega da clínica, nunca roda código na página. Do estilo, só o alinhamento fica.
const purificador = DOMPurify(window)
purificador.addHook('uponSanitizeAttribute', (_, dado) => {
  if (dado.attrName !== 'style') return
  const alinhamento = /text-align:\s*(?:left|center|right)/i.exec(dado.attrValue)
  if (alinhamento) dado.attrValue = alinhamento[0]
  else dado.keepAttr = false
})
const limpar = (html) => purificador.sanitize(html, { USE_PROFILES: { html: true }, FORBID_TAGS: ['style', 'form', 'input', 'button', 'img', 'video', 'audio'], FORBID_ATTR: ['class', 'id'] })
const escapar = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')
const htmlDe = (a) => limpar(a.conteudoHTML || escapar(a.conteudo || ''))
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`

const Cores = ({ valor, aoMudar, pequena }) => (
  <div className={`cores-grid ${pequena ? 'cores-grid--pequena' : ''}`}>
    {CORES.map(([nome, cor]) => (
      <button key={cor} type="button" className={`cor-option ${valor === cor ? 'selected' : ''}`} style={{ backgroundColor: cor }} title={nome} aria-label={nome} aria-pressed={valor === cor} onClick={() => aoMudar(cor)} />
    ))}
  </div>
)

// Foto em tela cheia, com setas quando há várias
function Visualizador({ fotos, inicio, aoFechar }) {
  const [i, setI] = useState(inicio)
  const ir = useCallback((passo) => setI((n) => (n + passo + fotos.length) % fotos.length), [fotos.length])
  useEffect(() => {
    const tecla = (e) => {
      if (e.key === 'Escape') aoFechar()
      if (e.key === 'ArrowRight') ir(1)
      if (e.key === 'ArrowLeft') ir(-1)
    }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [aoFechar, ir])
  return createPortal(
    <div className="nota-foto-tela" role="dialog" aria-modal="true" aria-label="Foto da anotação" onClick={(e) => { if (e.target === e.currentTarget) aoFechar() }}>
      <button type="button" className="nota-foto-tela__fechar" onClick={aoFechar} aria-label="Fechar" autoFocus><FontAwesomeIcon icon={faTimes} /></button>
      <FotoInteira id={fotos[i]} origem="anotacoes" alt={`Foto ${i + 1} de ${fotos.length}`} />
      {fotos.length > 1 ? <>
        <button type="button" className="nota-foto-tela__seta nota-foto-tela__seta--esq" onClick={() => ir(-1)} aria-label="Foto anterior"><FontAwesomeIcon icon={faChevronLeft} /></button>
        <button type="button" className="nota-foto-tela__seta nota-foto-tela__seta--dir" onClick={() => ir(1)} aria-label="Próxima foto"><FontAwesomeIcon icon={faChevronRight} /></button>
        <span className="nota-foto-tela__conta">{i + 1} / {fotos.length}</span>
      </> : null}
    </div>,
    document.body
  )
}

function Formulario({ inicial, pastas, aoSalvar, aoFechar }) {
  const [f, setF] = useState(inicial)
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [enviando, setEnviando] = useState(0)
  const editor = useRef(null)
  const topo = useRef(null)
  const seletor = useRef(null)
  useEffect(() => {
    editor.current.innerHTML = htmlDe(inicial)
    topo.current.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [inicial])

  // A foto vai para a Galeria na hora e a anotação guarda só a referência
  const adicionarFotos = async (arquivos) => {
    const lista = [...arquivos].slice(0, MAX_FOTOS - f.fotos.length)
    setErro(arquivos.length > lista.length ? `Cada anotação pode ter até ${MAX_FOTOS} fotos.` : '')
    setEnviando(lista.length)
    for (const arquivo of lista) {
      try {
        const item = await guardarFoto(arquivo)
        setF((atual) => ({ ...atual, fotos: [...atual.fotos, item.id] }))
      } catch (e) { setErro(erroDe(e)) }
      setEnviando((n) => n - 1)
    }
  }

  const salvar = async (e) => {
    e.preventDefault()
    const conteudo = editor.current.innerText.trim()
    if (!f.titulo.trim()) return setErro('Preencha o título.')
    if (!conteudo && !f.fotos.length) return setErro('Escreva alguma coisa ou coloque uma foto.')
    setErro('')
    setSalvando(true)
    const dados = {
      titulo: f.titulo.trim(), categoria: f.categoria, cor: f.cor, conteudo,
      conteudoHTML: conteudo ? limpar(editor.current.innerHTML) : '', pastaId: f.pastaId || null, fotos: f.fotos
    }
    try {
      aoSalvar(dadosDe(inicial.id ? await api.patch(`/anotacoes/${inicial.id}`, dados) : await api.post('/anotacoes', dados)))
    } catch (err) {
      setErro(erroDe(err, 'Erro ao salvar anotação. Tente novamente.'))
      setSalvando(false)
    }
  }

  return (
    <div className="anotacao-form-container" ref={topo}>
      <form className="anotacao-form" onSubmit={salvar}>
        <div className="form-header"><h3>{inicial.id ? 'Editar Anotação' : 'Nova Anotação'}</h3></div>
        <div className="form-group">
          <label htmlFor="titulo">Título</label>
          <input id="titulo" type="text" value={f.titulo} maxLength={255} onChange={(e) => setF({ ...f, titulo: e.target.value })} placeholder="Digite o título..." autoFocus />
        </div>
        <div className="form-linha">
          <div className="form-group">
            <label htmlFor="pasta">Pasta</label>
            <select id="pasta" value={f.pastaId ?? ''} onChange={(e) => setF({ ...f, pastaId: e.target.value || null })}>
              <option value="">Sem pasta</option>
              {pastas.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label htmlFor="categoria">Categoria</label>
            <select id="categoria" value={f.categoria} onChange={(e) => setF({ ...f, categoria: e.target.value })}>
              {CATEGORIAS.map((c) => <option key={c}>{c}</option>)}
            </select>
          </div>
        </div>
        <div className="form-group">
          <label id="rotulo-conteudo">Conteúdo</label>
          <div>
            <div className="editor-toolbar">
              {FERRAMENTAS.map((x, i) => (x ? (
                <button key={x[0]} type="button" className="toolbar-btn" title={x[2]} aria-label={x[2]} onMouseDown={(e) => e.preventDefault()} onClick={() => { editor.current.focus(); document.execCommand(x[0]) }}>
                  <FontAwesomeIcon icon={x[1]} />
                </button>
              ) : <div key={i} className="toolbar-divider" />))}
            </div>
            <div
              ref={editor}
              contentEditable
              role="textbox"
              aria-multiline="true"
              aria-labelledby="rotulo-conteudo"
              className="editor-content"
              data-placeholder="Digite o conteúdo da anotação..."
              onPaste={(e) => {
                e.preventDefault()
                const imagens = [...e.clipboardData.files].filter((a) => a.type.startsWith('image/'))
                const html = e.clipboardData.getData('text/html')
                const texto = e.clipboardData.getData('text/plain')
                if (texto && html) document.execCommand('insertHTML', false, limpar(html))
                else if (texto) document.execCommand('insertText', false, texto)
                else if (imagens.length && !enviando) adicionarFotos(imagens)
              }}
            />
          </div>
        </div>
        <div className="form-group">
          <label>Fotos</label>
          <div className="nota-fotos-form">
            {f.fotos.map((id, i) => (
              <div key={id} className="nota-foto-mini">
                <Miniatura id={id} origem="anotacoes" alt={`Foto ${i + 1}`} />
                <button type="button" onClick={() => setF({ ...f, fotos: f.fotos.filter((x) => x !== id) })} aria-label={`Tirar a foto ${i + 1}`}><FontAwesomeIcon icon={faTimes} /></button>
              </div>
            ))}
            {Array.from({ length: enviando }, (_, i) => <div key={`e${i}`} className="nota-foto-mini foto-mini--carregando" role="status" aria-label="Enviando foto" />)}
            {!enviando && f.fotos.length < MAX_FOTOS ? (
              <button type="button" className="nota-foto-add" onClick={() => seletor.current.click()}><FontAwesomeIcon icon={faCamera} /><span>Foto</span></button>
            ) : null}
            <input ref={seletor} type="file" accept="image/*" multiple hidden onChange={(e) => { adicionarFotos(e.target.files); e.target.value = '' }} />
          </div>
          <small className="anotacoes-dica">As fotos também ficam guardadas na sua Galeria.</small>
        </div>
        <div className="form-group">
          <label>Cor do Post-it</label>
          <Cores valor={f.cor} aoMudar={(cor) => setF({ ...f, cor })} />
        </div>
        {erro ? <p className="galeria__erro" role="alert">{erro}</p> : null}
        <div className="form-actions">
          <button type="button" className="btn-cancelar" onClick={aoFechar} disabled={salvando}>Cancelar</button>
          <button type="submit" className="btn-salvar" disabled={salvando || enviando > 0}>
            {salvando ? <><FontAwesomeIcon icon={faSpinner} spin /> Salvando...</> : enviando ? 'Enviando fotos...' : inicial.id ? 'Salvar Alterações' : 'Criar Anotação'}
          </button>
        </div>
      </form>
    </div>
  )
}

function FormPasta({ inicial, aoSalvar, aoFechar }) {
  const [nome, setNome] = useState(inicial?.nome ?? '')
  const [cor, setCor] = useState(inicial?.cor ?? '#90CAF9')
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  const salvar = async (e) => {
    e.preventDefault()
    setErro('')
    setSalvando(true)
    try {
      aoSalvar(dadosDe(inicial ? await api.patch(`/anotacoes/pastas/${inicial.id}`, { nome, cor }) : await api.post('/anotacoes/pastas', { nome, cor })))
    } catch (err) {
      setErro(erroDe(err))
      setSalvando(false)
    }
  }
  return (
    <form className="anotacao-form-container pasta-form" onSubmit={salvar}>
      <div className="form-group">
        <label htmlFor="pasta-nome">{inicial ? 'Novo título da pasta' : 'Título da pasta'}</label>
        <input id="pasta-nome" type="text" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={80} placeholder="Ex.: Anatomia, Farmacologia, Protocolos" autoFocus required />
      </div>
      <Cores valor={cor} aoMudar={setCor} pequena />
      {erro ? <p className="galeria__erro" role="alert">{erro}</p> : null}
      <div className="form-actions">
        <button type="button" className="btn-cancelar" onClick={aoFechar}>Cancelar</button>
        <button type="submit" className="btn-salvar" disabled={salvando}>{inicial ? 'Salvar' : 'Criar pasta'}</button>
      </div>
    </form>
  )
}

function Cartao({ a, pasta, excluindo, aoEditar, aoExcluir, aoVerFoto }) {
  return (
    <article className="anotacao-card" style={{ backgroundColor: a.cor }}>
      <div className="anotacao-header">
        <span className="anotacao-categoria">{pasta ? <><FontAwesomeIcon icon={faFolder} /> {pasta.nome}</> : a.categoria}</span>
        <div className="anotacao-actions">
          <button type="button" className="btn-edit" onClick={aoEditar} title="Editar" aria-label={`Editar ${a.titulo || 'foto'}`} disabled={excluindo}><FontAwesomeIcon icon={faEdit} /></button>
          <button type="button" className="btn-delete" onClick={aoExcluir} title="Excluir" aria-label={`Excluir ${a.titulo || 'foto'}`} disabled={excluindo}><FontAwesomeIcon icon={excluindo ? faSpinner : faTrash} spin={excluindo} /></button>
        </div>
      </div>
      {a.titulo ? <h3 className="anotacao-titulo">{a.titulo}</h3> : null}
      {a.fotos?.length ? (
        <div className="nota-fotos">
          {a.fotos.slice(0, 4).map((id, i) => (
            <button key={id} type="button" onClick={() => aoVerFoto(i)} aria-label={`Ver foto ${i + 1} de ${a.titulo}`}>
              <Miniatura id={id} origem="anotacoes" />
              {i === 3 && a.fotos.length > 4 ? <span className="nota-fotos__mais">+{a.fotos.length - 4}</span> : null}
            </button>
          ))}
        </div>
      ) : null}
      {a.conteudo ? <div className="anotacao-conteudo" dangerouslySetInnerHTML={{ __html: htmlDe(a) }} /> : null}
      <div className="anotacao-footer"><span className="anotacao-data">{dataHora(a.createdAt)}</span></div>
    </article>
  )
}

const Anotacoes = () => {
  const { selectedClinicData } = useAuth()
  const { alertConfig, showError, hideAlert } = useAlert()
  const [lista, setLista] = useState(null)
  const [pastas, setPastas] = useState([])
  const [aberta, setAberta] = useState(null) // id da pasta aberta, ou null para a tela inicial
  const [editando, setEditando] = useState(null)
  const [editandoPasta, setEditandoPasta] = useState(null) // 'nova' ou a pasta
  const [foto, setFoto] = useState(null)
  const [busca, setBusca] = useState('')
  const [subindo, setSubindo] = useState(0) // fotos soltas sendo enviadas
  const [excluindo, setExcluindo] = useState(null)
  const [falhou, setFalhou] = useState(false)
  const seletorFotos = useRef(null)

  const carregar = async () => {
    setFalhou(false)
    api.get('/anotacoes/pastas').then((r) => setPastas(dadosDe(r)), (e) => console.error('Pastas:', e))
    try {
      const r = dadosDe(await api.get('/anotacoes', { params: { limit: 1000 } }))
      setLista(Array.isArray(r) ? r : r.data)
    } catch (e) {
      setFalhou(true)
      showError(erroDe(e, 'Erro ao carregar anotações. Tente novamente.'))
    }
  }
  useEffect(() => {
    // Plano só chat e conta grátis não têm consultório selecionado
    const semConsultorio = localStorage.getItem('planoAcesso') === 'chat' || localStorage.getItem('nodon_free_funnel') === '1'
    if ((semConsultorio && localStorage.getItem('token')) || selectedClinicData) carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedClinicData])

  const pasta = pastas.find((p) => p.id === aberta)
  const irPara = (id) => { setAberta(id); setEditando(null); setEditandoPasta(null) }

  const excluir = async (a, pergunta) => {
    if (!window.confirm(pergunta)) return
    setExcluindo(a.id)
    try {
      await api.delete(`/anotacoes/${a.id}`)
      setLista((l) => l.filter((x) => x.id !== a.id))
      setEditando((e) => (e?.id === a.id ? null : e))
    } catch (e) {
      showError(erroDe(e, 'Erro ao excluir anotação. Tente novamente.'))
    } finally {
      setExcluindo(null)
    }
  }
  const excluirPasta = async () => {
    if (!window.confirm(`Apagar a pasta "${pasta.nome}"? O que está nela não é apagado: fica em "Sem pasta".`)) return
    try {
      await api.delete(`/anotacoes/pastas/${pasta.id}`)
      setLista((l) => l.map((a) => (a.pastaId === pasta.id ? { ...a, pastaId: null } : a)))
      setPastas((l) => l.filter((p) => p.id !== pasta.id))
      irPara(null)
    } catch (e) { showError(erroDe(e)) }
  }
  const salvou = (a) => {
    setLista((l) => (l.some((x) => x.id === a.id) ? l.map((x) => (x.id === a.id ? a : x)) : [a, ...l]))
    setEditando(null)
  }
  const salvouPasta = (p) => {
    setPastas((l) => [...l.filter((x) => x.id !== p.id), p].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')))
    irPara(p.id) // pasta nova já abre para pôr as anotações dentro
  }
  // Foto solta: vai para a Galeria e entra aqui como um item só com a foto
  const enviarFotos = async (arquivos) => {
    const fotos = [...arquivos].slice(0, 30)
    setSubindo(fotos.length)
    for (const arquivo of fotos) {
      try {
        const item = await guardarFoto(arquivo)
        const a = dadosDe(await api.post('/anotacoes', { titulo: '', conteudo: '', conteudoHTML: '', categoria: 'Outro', cor: '#FFE082', pastaId: aberta, fotos: [item.id] }))
        setLista((l) => [a, ...l])
      } catch (e) { showError(erroDe(e)) }
      setSubindo((n) => n - 1)
    }
  }

  const termo = busca.trim().toLowerCase()
  const dasPastas = Object.fromEntries(pastas.map((p) => [p.id, p]))
  // A foto solta cuja imagem foi apagada da Galeria não tem mais o que mostrar
  const itens = (lista ?? []).filter((a) => a.titulo || a.conteudo || a.fotos?.length)
  const visiveis = itens.filter((a) => (termo
    ? `${a.titulo} ${a.categoria} ${a.conteudo} ${dasPastas[a.pastaId]?.nome ?? ''}`.toLowerCase().includes(termo)
    : aberta ? a.pastaId === aberta : !dasPastas[a.pastaId]))
  const solta = (a) => !a.titulo && !a.conteudo
  const soltas = termo ? [] : visiveis.filter(solta)
  const notas = termo ? visiveis : visiveis.filter((a) => !solta(a))
  const conta = (p) => {
    const dela = itens.filter((a) => a.pastaId === p.id)
    const fotos = dela.filter(solta).length
    return [dela.length - fotos || !fotos ? plural(dela.length - fotos, 'anotação', 'anotações') : '', fotos ? plural(fotos, 'foto', 'fotos') : ''].filter(Boolean).join(' · ')
  }

  return (
    <div className="anotacoes-container">
      <AlertModal show={alertConfig.show} type={alertConfig.type} title={alertConfig.title} message={alertConfig.message} onClose={hideAlert} />

      <div className="anotacoes-header">
        {pasta && !termo ? (
          <div className="pasta-topo">
            <button type="button" className="pasta-voltar" onClick={() => irPara(null)}><FontAwesomeIcon icon={faArrowLeft} /> Anotações</button>
            <h1><FontAwesomeIcon icon={faFolder} style={{ color: pasta.cor }} /> <span>{pasta.nome}</span></h1>
            {pasta.minha ? (
              <div className="anotacao-actions">
                <button type="button" className="btn-edit" onClick={() => setEditandoPasta(pasta)} title="Mudar título e cor" aria-label="Mudar título e cor da pasta"><FontAwesomeIcon icon={faEdit} /></button>
                <button type="button" className="btn-delete" onClick={excluirPasta} title="Apagar pasta" aria-label="Apagar a pasta"><FontAwesomeIcon icon={faTrash} /></button>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="anotacoes-header-left">
            <FontAwesomeIcon icon={faStickyNote} className="anotacoes-icon" />
            <div>
              <h1>Anotações</h1>
              <p>Lembretes, estudos e fotos em pastas</p>
            </div>
          </div>
        )}
        <div className="anotacoes-botoes">
          {!aberta ? <button type="button" className="btn-nova-pasta" onClick={() => setEditandoPasta('nova')} disabled={!lista}><FontAwesomeIcon icon={faFolderPlus} /> Nova pasta</button> : null}
          <button type="button" className="btn-nova-pasta" onClick={() => seletorFotos.current.click()} disabled={!lista || subindo > 0}><FontAwesomeIcon icon={faCamera} /> {subindo ? `Enviando ${subindo}...` : 'Fotos'}</button>
          <input ref={seletorFotos} type="file" accept="image/*" multiple hidden onChange={(e) => { enviarFotos(e.target.files); e.target.value = '' }} />
          <button type="button" className="btn-nova-anotacao" onClick={() => setEditando({ ...NOVA, pastaId: aberta })} disabled={!lista}><FontAwesomeIcon icon={faPlus} /> Nova Anotação</button>
        </div>
      </div>

      {itens.length || pastas.length ? (
        <input className="anotacoes-busca" type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar em todas as anotações" aria-label="Buscar anotações" />
      ) : null}
      {editandoPasta ? <FormPasta key={editandoPasta.id ?? 'nova'} inicial={editandoPasta === 'nova' ? null : editandoPasta} aoSalvar={salvouPasta} aoFechar={() => setEditandoPasta(null)} /> : null}
      {editando ? <Formulario key={editando.id ?? 'nova'} inicial={editando} pastas={pastas} aoSalvar={salvou} aoFechar={() => setEditando(null)} /> : null}

      {!lista ? (
        <div className="anotacoes-loading">
          {falhou ? <button type="button" className="btn-nova-pasta" onClick={carregar}>Tentar de novo</button> : <><FontAwesomeIcon icon={faSpinner} spin size="2x" /><p>Carregando anotações...</p></>}
        </div>
      ) : (
        <>
          {!aberta && !termo && pastas.length ? (
            <div className="pastas-grid">
              {pastas.map((p) => (
                <button key={p.id} type="button" className="pasta-card" onClick={() => irPara(p.id)} style={{ '--pasta': p.cor }}>
                  <FontAwesomeIcon icon={faFolder} className="pasta-card__icone" />
                  <strong>{p.nome}</strong>
                  <small>{conta(p)}</small>
                </button>
              ))}
            </div>
          ) : null}
          {!aberta && !termo && pastas.length && visiveis.length ? <h2 className="anotacoes-secao">Sem pasta</h2> : null}
          {soltas.length || subindo ? (
            <div className="fotos-soltas">
              {Array.from({ length: subindo }, (_, i) => <div key={`s${i}`} className="foto-solta foto-mini--carregando" role="status" aria-label="Enviando foto" />)}
              {soltas.map((a, i) => (
                <div key={a.id} className="foto-solta">
                  <button type="button" onClick={() => setFoto({ fotos: soltas.map((x) => x.fotos[0]), i })} aria-label={`Ver foto ${i + 1}`}><Miniatura id={a.fotos[0]} origem="anotacoes" /></button>
                  <button type="button" className="foto-solta__tirar" disabled={excluindo === a.id} onClick={() => excluir(a, 'Tirar esta foto daqui? Ela continua guardada na Galeria.')} aria-label={`Tirar a foto ${i + 1}`}><FontAwesomeIcon icon={faTimes} /></button>
                </div>
              ))}
            </div>
          ) : null}
          {notas.length ? (
            <div className="anotacoes-grid">
              {notas.map((a) => (
                <Cartao
                  key={a.id}
                  a={a}
                  pasta={termo ? dasPastas[a.pastaId] : null}
                  excluindo={excluindo === a.id}
                  aoEditar={() => setEditando({ ...a, fotos: a.fotos ?? [] })}
                  aoExcluir={() => excluir(a, `Excluir a anotação "${a.titulo || 'sem título'}"?${a.fotos?.length ? ' As fotos continuam na Galeria.' : ''}`)}
                  aoVerFoto={(i) => setFoto({ fotos: a.fotos, i })}
                />
              ))}
            </div>
          ) : termo ? <p className="anotacoes-dica">Nada encontrado para "{busca}".</p>
            : editando || editandoPasta || soltas.length || subindo ? null
              : aberta ? <p className="anotacoes-dica">Pasta vazia. Toque em "Fotos" para guardar fotos soltas ou em "Nova Anotação" para texto com fotos.</p>
                : !pastas.length ? (
                  <div className="anotacoes-empty">
                    <FontAwesomeIcon icon={faStickyNote} />
                    <p>Nenhuma anotação ainda</p>
                    <button type="button" className="btn-nova-anotacao-empty" onClick={() => setEditando({ ...NOVA })}>Criar primeira anotação</button>
                  </div>
                ) : null}
        </>
      )}
      {foto ? <Visualizador fotos={foto.fotos} inicio={foto.i} aoFechar={() => setFoto(null)} /> : null}
    </div>
  )
}

export default Anotacoes
