import { Navigate, useLocation, useSearchParams } from 'react-router-dom'

/**
 * /checkout: a compra acontece só no chat. Links antigos (anúncios, parceiros) e os botões das páginas
 * de venda caem aqui e seguem para o chat já com o plano e o cupom escolhidos.
 */
export default function ComprarNoChat() {
  const [params] = useSearchParams()
  const { state } = useLocation()
  const comprar = {
    plano: params.get('plano') || '',
    planoId: params.get('planoId') || '',
    cupom: (params.get('cupom') || params.get('coupon') || '').trim().toUpperCase(),
    nome: params.get('nome') || '',
    email: params.get('email') || '',
    telefone: params.get('telefone') || '',
    ...state?.comprar
  }
  return <Navigate to="/" replace state={{ comprar }} />
}
