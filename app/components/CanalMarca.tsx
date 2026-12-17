// Logo de cada canal de venta (en /canales). Plataformas: su logo (PNG en public/canales);
// Local y Mayorista: etiqueta con emoji.
// localPal / localMdp: el Local separado por sucursal en /canales (16-dic-2026); 'local' = los dos juntos.
export type CanalId = 'online' | 'ml' | 'local' | 'localPal' | 'localMdp' | 'shopify' | 'mayorista';

const LOGOS: Partial<Record<CanalId, { src: string; alt: string }>> = {
  online: { src: '/canales/empretienda-logo.png', alt: 'Empretienda' },
  ml: { src: '/canales/mercadolibre-logo.png', alt: 'Mercado Libre' },
  shopify: { src: '/canales/shopify-logo.png', alt: 'Shopify' },
};

const ETIQUETAS: Partial<Record<CanalId, { emoji: string; texto: string }>> = {
  local: { emoji: '🛍️ 🛒', texto: 'LOCAL' },
  localPal: { emoji: '🛍️', texto: 'LOCAL PALERMO' },
  localMdp: { emoji: '🌊', texto: 'LOCAL MDP' },
  mayorista: { emoji: '📦', texto: 'MAYORISTA' },
};

export default function CanalMarca({ id, chico }: { id: CanalId; chico?: boolean }) {
  const alto = chico ? 'h-6' : 'h-7';
  const logo = LOGOS[id];
  if (logo) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={logo.src} alt={logo.alt} className={`${alto} w-auto rounded-md`} />;
  }
  return (
    <span className={`${alto} inline-flex items-center gap-1.5 rounded-md bg-white px-2 text-xs font-extrabold tracking-wide text-slate-950`}>
      <span className="text-sm leading-none">{ETIQUETAS[id]?.emoji}</span>
      {ETIQUETAS[id]?.texto}
    </span>
  );
}
