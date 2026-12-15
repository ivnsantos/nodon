// Instalação da NODON como app (PWA). O site normal continua igual: instalar é opcional.
let promptEvent = null
let installed = false
const listeners = new Set()

const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true

let snapshot = { canPrompt: false, hidden: false }
const update = () => {
  snapshot = { canPrompt: !!promptEvent, hidden: installed || isStandalone() }
  listeners.forEach((fn) => fn())
}

// Chamado antes do React montar: o navegador dispara beforeinstallprompt uma vez só
export const initInstallApp = () => {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    promptEvent = event
    installed = false
    update()
  })
  window.addEventListener('appinstalled', () => {
    promptEvent = null
    installed = true
    update()
  })
  update()

  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {})
    })
  }
}

export const subscribeInstall = (fn) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
export const getInstallSnapshot = () => snapshot

// true = o navegador abriu a própria janela de instalação
export const promptInstall = async () => {
  const event = promptEvent
  if (!event) return false
  promptEvent = null // cada evento só pode ser usado uma vez
  try {
    await event.prompt()
    await event.userChoice
    return true
  } catch {
    return false
  } finally {
    update()
  }
}

// Passo a passo para quando o navegador não deixa abrir a instalação por botão
export const getInstallGuide = (nav = window.navigator) => {
  const ua = nav.userAgent
  const iOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && nav.maxTouchPoints > 1)
  if (iOS) {
    return {
      title: 'Instalar no iPhone ou iPad',
      steps: ['Abra esta página no Safari.', 'Toque no botão Compartilhar.', 'Escolha "Adicionar à Tela de Início" e confirme.']
    }
  }
  if (/Android/.test(ua)) {
    return {
      title: 'Instalar no Android',
      steps: ['Abra esta página no Chrome.', 'Toque no menu de três pontos.', 'Escolha "Instalar app" ou "Adicionar à tela inicial".']
    }
  }
  if (/Edg\//.test(ua)) {
    return {
      title: 'Instalar pelo Edge',
      steps: ['Abra o menu de três pontos, no canto superior direito.', 'Entre em "Aplicativos" (ou "Mais ferramentas" e depois "Aplicativos").', 'Clique em "Instalar NODON" e confirme.'],
      note: 'Se já estiver instalada, abra a NODON pelo menu de aplicativos do computador.'
    }
  }
  if (/Chrome\//.test(ua) && !/OPR\//.test(ua)) {
    return {
      title: 'Instalar pelo Chrome',
      steps: ['Abra o menu de três pontos, no canto superior direito.', 'Entre em "Transmitir, salvar e compartilhar".', 'Clique em "Instalar NODON" e confirme.'],
      note: 'Se já estiver instalada, abra a NODON pelo menu de aplicativos do computador.'
    }
  }
  if (/Macintosh/.test(ua) && /Safari\//.test(ua) && !/Firefox|OPR\//.test(ua)) {
    return {
      title: 'Instalar no Mac pelo Safari',
      steps: ['Na barra de menus, clique em "Arquivo".', 'Escolha "Adicionar ao Dock".', 'Clique em "Adicionar".'],
      note: 'Precisa do macOS Sonoma ou mais novo. Em versões anteriores, use o Chrome ou o Edge.'
    }
  }
  return {
    title: 'Instalar a NODON',
    steps: ['Abra www.nodon.com.br no Chrome ou no Edge.', 'Clique em "Baixar app".', 'Confirme a instalação.'],
    note: 'Este navegador pode não instalar sites como app. Funciona no Windows, no Mac e no Linux.'
  }
}
