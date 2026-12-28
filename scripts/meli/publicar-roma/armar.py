#!/usr/bin/env python3
"""Arma los payloads de las publicaciones Roma (materas x3 colores + 2 kits) para Mercado Libre.
Uso: armar.py PRECIO_MATERA PRECIO_KIT STOCK  -> escribe payloads.json"""
import json, sys
CDN = 'https://d22fxaf9t8d39k.cloudfront.net/'
S = json.load(open(sys.argv[4] if len(sys.argv) > 4 else 'fotos.json'))
precio_matera, precio_kit, stock = float(sys.argv[1]), float(sys.argv[2]), int(sys.argv[3])

def pics(keys):
    seen, out = set(), []
    for k, idxs in keys:
        for i in idxs:
            u = CDN + S[k][i]
            if u not in seen:
                seen.add(u); out.append({'source': u})
    return out[:12]

TERMS = [{'id': 'WARRANTY_TYPE', 'value_name': 'Garantía del vendedor'}, {'id': 'WARRANTY_TIME', 'value_name': '30 días'}]
SHIP = {'mode': 'me2', 'free_shipping': True, 'local_pick_up': True}
def base(fam, cat, precio, attrs, fotos):
    return {'family_name': fam, 'category_id': cat, 'price': precio, 'currency_id': 'ARS',
            'available_quantity': stock, 'buying_mode': 'buy_it_now', 'condition': 'new',
            'listing_type_id': 'gold_pro', 'sale_terms': TERMS, 'shipping': SHIP, 'pictures': fotos,
            'attributes': [{'id': k, 'value_name': v} for k, v in attrs.items()]}

COMUN = {'BRAND': 'Mateando', 'ITEM_CONDITION': 'Nuevo', 'VALUE_ADDED_TAX': '21 %', 'IMPORT_DUTY': '0 %',
         'EMPTY_GTIN_REASON': 'Otra razón'}
DESC_MATERA = """MATERA ROMA - MATEANDO

El equilibrio perfecto entre estilo y comodidad para tus mates de todos los días.

- Diseño tipo puffer, súper liviano y resistente.
- Manijas cortas + correa larga regulable para llevarla como más te guste (de mano o cruzada).
- Espacio ideal y protegido para tu termo, mate y yerbera.
- Disponible en 3 colores: Beige, Negro y Rosa.

IMPORTANTE: la publicación es por la matera sola. El termo, el mate y los accesorios de las fotos son ilustrativos y no están incluidos.

Sumala a tu equipo y llevá tus mates a todos lados.
¡Gracias por elegir Mateando!"""
def desc_kit(color_matera, termo, mate):
    return f"""KIT MATERO ROMA - MATEANDO

Todo lo que necesitás para cebar mate donde quieras, con un diseño prolijo y elegante. Listo para regalar o para usar todos los días.

INCLUYE:
- Matera Roma {color_matera}: tipo puffer, liviana y resistente, con manijas cortas y correa larga.
- {termo}: con base antideslizante, mantiene la temperatura hasta 20 horas.
- {mate}.
- Bombilla pico de loro de acero inoxidable, curva y fácil de limpiar.
- Yerbera de gamuza marrón, ideal para transportar la yerba.

CARACTERÍSTICAS:
- Combo matero completo de 5 piezas.
- Ideal para llevar al trabajo, la playa, la facultad o de viaje.
- Estética prolija y femenina, perfecta como regalo.

¡Gracias por elegir Mateando!"""

FAM_M = 'Bolso Matero Matera Roma Puffer Con Correa Porta Termo'
MAT = {**COMUN, 'MODEL': 'Roma', 'MATERA_BAG_TYPE': 'Bolso', 'PATTERN_NAME': 'Lisa',
       'SELLER_PACKAGE_HEIGHT': '20 cm', 'SELLER_PACKAGE_LENGTH': '20 cm', 'SELLER_PACKAGE_WIDTH': '20 cm', 'SELLER_PACKAGE_WEIGHT': '500 g'}
KIT = {**COMUN, 'MODEL': '5 en 1', 'IS_FACTORY_KIT': 'No', 'PIECES_NUMBER': '5', 'PATTERN_NAME': 'Kit Matero Roma',
       'INCLUDES_THERMOS': 'Sí', 'INCLUDES_YERBERA': 'Sí', 'INCLUDES_SUGAR_BOWL': 'No', 'INCLUDES_MATE_STRAW': 'Sí',
       'INCLUDES_MATE_BAG': 'Sí', 'INCLUDES_MATE_GOURD': 'Sí',
       'SELLER_PACKAGE_HEIGHT': '30 cm', 'SELLER_PACKAGE_LENGTH': '20 cm', 'SELLER_PACKAGE_WIDTH': '20 cm', 'SELLER_PACKAGE_WEIGHT': '1000 g'}
FAM_K = 'Kit Matero Roma Termo 1l Mate Ranchero Matera Yerbera'
out = [
 {'nombre': 'Matera Roma Beige', 'desc': DESC_MATERA, 'item': base(FAM_M, 'MLA432057', precio_matera, {**MAT, 'COLOR': 'Beige'}, pics([('m_beige', [4, 0, 1, 2, 3, 5, 6, 7, 8, 9])]))},
 {'nombre': 'Matera Roma Negro', 'desc': DESC_MATERA, 'item': base(FAM_M, 'MLA432057', precio_matera, {**MAT, 'COLOR': 'Negro'}, pics([('m_negro', [6, 0, 1, 2, 3, 4, 5, 7])]))},
 {'nombre': 'Matera Roma Rosa', 'desc': DESC_MATERA, 'item': base(FAM_M, 'MLA432057', precio_matera, {**MAT, 'COLOR': 'Rosa'}, pics([('m_rosa', [0, 10, 1, 2, 3, 4, 5, 6, 7, 8, 9])]))},
 {'nombre': 'Kit Roma Beige', 'desc': desc_kit('Beige', 'Termo Mateando Classic 1 litro Beige', 'Mate Ranchero Blanco'),
  'item': base(FAM_K, 'MLA392279', precio_kit, {**KIT, 'COLOR': 'Beige', 'MAIN_COLOR': 'Beige'}, pics([('kitbeige', [0]), ('m_beige', [4, 0, 1, 3, 5, 6])]))},
 {'nombre': 'Kit Roma Rosa', 'desc': desc_kit('Rosa', 'Termo Mateando Classic 1 litro Rosa', 'Mate Ranchero 4.0 Rosa'),
  'item': base(FAM_K, 'MLA392279', precio_kit, {**KIT, 'COLOR': 'Rosa', 'MAIN_COLOR': 'Rosa'}, pics([('kitrosa', [0, 1]), ('m_rosa', [0, 10, 2, 1, 6])]))},
]
for o in out: assert len(o['item']['family_name']) <= 60, len(o['item']['family_name'])
json.dump(out, open('payloads.json', 'w'), ensure_ascii=False, indent=1)
print('ok', [(o['nombre'], len(o['item']['pictures'])) for o in out], len(FAM_M), len(FAM_K))
