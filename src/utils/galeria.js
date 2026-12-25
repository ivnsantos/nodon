import api from './api'

const TAMANHO_DA_PARTE = 3 * 1024 * 1024 // a Vercel recusa pedidos acima de 4,5 MB
export const MAX_ARQUIVO = 25 * 1024 * 1024
export const ACEITA = '.pdf,.docx,.xlsx,.txt,.md,.csv'

export const dadosDe = (r) => r.data?.data ?? r.data
export const erroDe = (e, padrao = 'Não deu certo agora. Tente de novo.') => {
  const m = e.response?.data?.message
  return (Array.isArray(m) ? m[0] : m) || (e.response || e.isAxiosError ? padrao : e.message) || padrao
}
export const extensao = (nome) => nome.split('.').pop().toLowerCase()
export const dataHora = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '')
export const nomeDeFoto = () => `Foto ${dataHora(Date.now()).replace(',', '')}.jpg`
export const ehFoto = (a) => a.type.startsWith('image/') || /\.hei[cf]$/i.test(a.name)

// ---------- Fotos: reduz no navegador antes de enviar ----------

// O Safari abre HEIC (foto do iPhone) pela tag <img> mesmo quando createImageBitmap recusa.
async function abrirImagem(arquivo) {
  const bitmap = await createImageBitmap(arquivo).catch(() => null)
  if (bitmap) return bitmap
  const img = new Image()
  img.src = URL.createObjectURL(arquivo)
  try {
    await img.decode()
    return img
  } catch {
    throw new Error('Não consegui abrir essa imagem. Use JPG, PNG ou WebP, ou tire um print da foto.')
  } finally {
    URL.revokeObjectURL(img.src)
  }
}

const MAX_FOTO = 900_000 // 4 fotos e um áudio cabem num pedido
const MAX_MINIATURA = 60_000

/** Devolve { foto, miniatura } em JPG (data URL). */
export async function prepararFoto(arquivo) {
  const imagem = await abrirImagem(arquivo)
  const largura = imagem.naturalWidth || imagem.width
  const altura = imagem.naturalHeight || imagem.height
  const reduzir = (maximo, opcoes) => {
    let url
    for (const [lado, qualidade] of opcoes) {
      const escala = Math.min(1, lado / Math.max(largura, altura))
      const tela = document.createElement('canvas')
      tela.width = Math.max(1, Math.round(largura * escala))
      tela.height = Math.max(1, Math.round(altura * escala))
      const ctx = tela.getContext('2d')
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, tela.width, tela.height)
      ctx.drawImage(imagem, 0, 0, tela.width, tela.height)
      url = tela.toDataURL('image/jpeg', qualidade)
      if (url.length <= maximo) break
    }
    return url
  }
  const foto = reduzir(MAX_FOTO, [[2000, 0.85], [1600, 0.8], [1400, 0.7], [1200, 0.55], [900, 0.45]])
  const miniatura = reduzir(MAX_MINIATURA, [[420, 0.7], [360, 0.55], [240, 0.5], [160, 0.4]])
  imagem.close?.()
  return { foto, miniatura }
}

const paraBlob = async (dataUrl) => (await fetch(dataUrl)).blob()

// ---------- Guardar e abrir ----------

export async function guardar(conteudo, nome, miniatura, albumId) {
  if (!conteudo.size) throw new Error(`"${nome}" está vazio.`)
  if (conteudo.size > MAX_ARQUIVO) throw new Error(`"${nome}" passa de 25 MB.`)
  let item = dadosDe(await api.post('/galeria', { nome, tamanho: conteudo.size, miniatura, albumId: albumId || undefined }))
  const { id, partes } = item
  for (let n = 0; n < partes; n++) {
    const form = new FormData()
    form.append('parte', conteudo.slice(n * TAMANHO_DA_PARTE, (n + 1) * TAMANHO_DA_PARTE), 'parte')
    const enviar = () => api.post(`/galeria/${id}/partes/${n}`, form, { headers: { 'Content-Type': 'multipart/form-data' } })
    // Queda de conexão no meio: tenta a mesma parte mais uma vez
    item = dadosDe(await enviar().catch((e) => (e.response ? Promise.reject(e) : enviar())))
  }
  if (miniatura) miniaturas.set(id, Promise.resolve(miniatura))
  return item
}

export async function guardarFoto(arquivo, albumId) {
  const { foto, miniatura } = await prepararFoto(arquivo)
  const base = (arquivo.name || '').replace(/\.[^.]+$/, '').slice(0, 100)
  // "image.jpg" é o nome que o celular dá a toda foto tirada na hora
  const nome = base && !/^image$/i.test(base) ? `${base}.jpg` : nomeDeFoto()
  return guardar(await paraBlob(foto), nome, miniatura, albumId)
}

export const guardarFotoPronta = async ({ data, miniatura }) => guardar(await paraBlob(data), nomeDeFoto(), miniatura)

// origem 'anotacoes' também abre as fotos que os colegas da clínica puseram nas anotações
const ROTAS = { galeria: { miniaturas: '/galeria/miniaturas', item: '/galeria' }, anotacoes: { miniaturas: '/anotacoes/miniaturas', item: '/anotacoes/fotos' } }

/** Baixa o conteúdo, juntando as partes. */
export async function baixar(id, origem = 'galeria') {
  const partes = []
  for (let n = 0; ; n++) {
    try {
      const { data } = await api.get(`${ROTAS[origem].item}/${id}/partes/${n}`, { responseType: 'blob' })
      partes.push(data)
      if (data.size < TAMANHO_DA_PARTE) break
    } catch (e) {
      if (n > 0 && e.response?.status === 404) break // a última parte tinha o tamanho cheio
      throw new Error('Não consegui abrir este item. Tente de novo.')
    }
  }
  return new Blob(partes, { type: partes[0].type })
}

export const baixarArquivo = async (item) => new File([await baixar(item.id)], item.nome, { type: item.mime })

export function salvarNoAparelho(arquivo) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(arquivo)
  a.download = arquivo.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
}

// ---------- Miniaturas: pedidas em grupo, só as que aparecem na tela ----------

const miniaturas = new Map()
const filas = {}

export function miniatura(id, origem = 'galeria') {
  if (!miniaturas.has(id)) {
    miniaturas.set(id, new Promise((ok) => {
      const fila = (filas[origem] ??= [])
      fila.push({ id, ok })
      if (fila.length === 1) setTimeout(() => pedir(origem), 60)
    }))
  }
  return miniaturas.get(id)
}

async function pedir(origem) {
  const fila = filas[origem]
  filas[origem] = []
  for (let i = 0; i < fila.length; i += 40) {
    const grupo = fila.slice(i, i + 40)
    api.post(ROTAS[origem].miniaturas, { ids: grupo.map((x) => x.id) }).then(dadosDe, () => null).then((r) => {
      for (const { id, ok } of grupo) {
        if (r?.[id]) { ok(r[id]); continue }
        // Sem miniatura (foto que veio do WhatsApp): usa a própria foto
        baixar(id, origem).then((b) => ok(URL.createObjectURL(b)), () => { miniaturas.delete(id); ok(null) })
      }
    })
  }
}

// Foto escolhida na Galeria, à espera de o chat abrir
let levada = null
export const levarAoChat = (item) => { levada = item }
export const pegarLevada = () => { const i = levada; levada = null; return i }
