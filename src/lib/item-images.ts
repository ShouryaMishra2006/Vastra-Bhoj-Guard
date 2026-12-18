export const SKU_IMAGES: Record<string, string> = {
  'SKU-DOWN-LT-01': 'https://images.unsplash.com/photo-1539533018447-63fcce2678e3?auto=format&fit=crop&w=700&q=80',
  'SKU-BATA-TREK-01': 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=700&q=80',
  'SKU-MERINO-BASE-01': 'https://images.unsplash.com/photo-1576566588028-4147f3842f27?auto=format&fit=crop&w=700&q=80',
  'SKU-ROHTANG-SHELL-01': 'https://images.unsplash.com/photo-1551028719-00167b16eac5?auto=format&fit=crop&w=700&q=80',
  'SKU-KIDS-SNOWSUIT-01': 'https://images.unsplash.com/photo-1519238263530-99bdd11df2ea?auto=format&fit=crop&w=700&q=80',
  'SKU-KULLU-BEANIE-01': 'https://images.unsplash.com/photo-1576871337622-98d48d1cf531?auto=format&fit=crop&w=700&q=80',
  'SKU-HAND-WARMERS-01': 'https://images.unsplash.com/photo-1516762689617-e1cffcef479d?auto=format&fit=crop&w=700&q=80',
  'SKU-SNOW-GOGGLES-01': 'https://images.unsplash.com/photo-1551698618-1dfe5d97d256?auto=format&fit=crop&w=700&q=80',
  'SKU-AWADH-SHAWL-01': 'https://images.unsplash.com/photo-1601924994987-69e26d50dc26?auto=format&fit=crop&w=700&q=80',
  'SKU-SHAADI-NEHRU-01': 'https://images.unsplash.com/photo-1594938298603-c8148c4dae35?auto=format&fit=crop&w=700&q=80',
  'SKU-SENIOR-BANDHGALA-01': 'https://images.unsplash.com/photo-1591047139829-d91aecb6caea?auto=format&fit=crop&w=700&q=80',
  'SKU-KIDS-VELVET-01': 'https://images.unsplash.com/photo-1522771930-78848d9293e8?auto=format&fit=crop&w=700&q=80',
  'SKU-NH27-FOGKIT-01': 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=700&q=80',
  'SKU-THERMAL-FLASK-01': 'https://images.unsplash.com/photo-1602143407151-7111542de6e8?auto=format&fit=crop&w=700&q=80',
  'SKU-GLOVE-TOUCH-01': 'https://images.unsplash.com/photo-1545291730-faff8ca1d4b0?auto=format&fit=crop&w=700&q=80',
  'SKU-FLEECE-MILD-01': 'https://images.unsplash.com/photo-1556905055-8f358a7a47b2?auto=format&fit=crop&w=700&q=80',
  'SKU-LUTYENS-PUFFER-01': 'https://images.unsplash.com/photo-1544022613-e87ca75a784a?auto=format&fit=crop&w=700&q=80',
  'SKU-CONNAUGHT-CARDIGAN-01': 'https://images.unsplash.com/photo-1434389677669-e08b4cac3105?auto=format&fit=crop&w=700&q=80',
  'SKU-NCR-SLIPON-01': 'https://images.unsplash.com/photo-1608256246200-53e635b5b65f?auto=format&fit=crop&w=700&q=80',
  'SKU-DELHI-N99-01': 'https://images.unsplash.com/photo-1584634731339-252c581abfc5?auto=format&fit=crop&w=700&q=80',
  'SKU-COLD-POWERBANK-01': 'https://images.unsplash.com/photo-1609091839311-d5365f9ff1c5?auto=format&fit=crop&w=700&q=80',
  'SKU-NUTRI-JOINT-01': 'https://images.unsplash.com/photo-1597318181409-cf64d0b5d8a2?auto=format&fit=crop&w=700&q=80',
  'SKU-HIMALAYAN-KAHWA-01': 'https://images.unsplash.com/photo-1544787219-7f47ccb76574?auto=format&fit=crop&w=700&q=80',
  'SKU-PURVANCHAL-SNACK-01': 'https://images.unsplash.com/photo-1599599810769-bcde5a160d32?auto=format&fit=crop&w=700&q=80',
  'SKU-LOWGI-SATTU-01': 'https://images.unsplash.com/photo-1505253716362-afaea1d3d1af?auto=format&fit=crop&w=700&q=80',
  'SKU-TILGUR-CHIKKI-01': 'https://images.unsplash.com/photo-1606312619070-d48b4c652a52?auto=format&fit=crop&w=700&q=80',
  'SKU-TULSI-THROAT-01': 'https://images.unsplash.com/photo-1563822249548-9a72b6353cd1?auto=format&fit=crop&w=700&q=80',
};

const CATEGORY_FALLBACK_IMAGES: Record<string, string> = {
  OUTERWEAR: 'https://images.unsplash.com/photo-1539533018447-63fcce2678e3?auto=format&fit=crop&w=700&q=80',
  MID_LAYER: 'https://images.unsplash.com/photo-1576566588028-4147f3842f27?auto=format&fit=crop&w=700&q=80',
  FOOTWEAR: 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=700&q=80',
  ACCESSORY: 'https://images.unsplash.com/photo-1602143407151-7111542de6e8?auto=format&fit=crop&w=700&q=80',
  NUTRITION: 'https://images.unsplash.com/photo-1544787219-7f47ccb76574?auto=format&fit=crop&w=700&q=80',
};

export function getItemImage(skuId: string, category?: string): string {
  return (
    SKU_IMAGES[skuId] ??
    (category ? CATEGORY_FALLBACK_IMAGES[category] : undefined) ??
    CATEGORY_FALLBACK_IMAGES.OUTERWEAR!
  );
}
