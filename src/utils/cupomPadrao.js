/** Cupom que já vem aplicado no Trimestral. Se ficar inativo no painel, vale o preço cheio. */
export const CUPOM_PADRAO = 'ANONOVO'

const PLANO_MENSAL_ID = '7b0f5c1e-2a64-4d0b-9c1d-4a5e0f3c2701'

/** O Mensal não tem cupom nenhum; o servidor também recusa (assinaturas.service.ts). */
export const aceitaCupom = (plano) => plano?.id !== PLANO_MENSAL_ID
