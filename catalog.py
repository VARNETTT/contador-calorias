"""Optional server-only shared OFF catalog. Never accept public client writes."""
import json, os, re, math, urllib.request, urllib.parse, urllib.error, logging

log = logging.getLogger(__name__)

def enabled():
    return bool(os.getenv('CATALOG_SUPABASE_URL') and os.getenv('CATALOG_SERVICE_ROLE_KEY'))

def rest(path, payload=None):
    base = os.environ['CATALOG_SUPABASE_URL'].rstrip('/').removesuffix('/rest/v1')
    key = os.environ['CATALOG_SERVICE_ROLE_KEY'].strip()
    headers = {'apikey':key, 'Content-Type':'application/json'}
    if key.startswith('eyJ'):
        headers['Authorization'] = 'Bearer ' + key
    if payload is not None and not path.startswith('rpc/'):
        headers['Prefer'] = 'resolution=ignore-duplicates,return=minimal'
    req = urllib.request.Request(
        base + '/rest/v1/' + path,
        data=None if payload is None else json.dumps(payload, allow_nan=False).encode(),
        headers=headers, method='GET' if payload is None else 'POST')
    try:
        with urllib.request.urlopen(req, timeout=3) as response:
            body = response.read()
            return json.loads(body) if body else None
    except urllib.error.HTTPError as e:
        log.error("Supabase HTTP status: %s", e.code)
        raise

def clean(raw):
    if not isinstance(raw, dict): return None
    code = str(raw.get('code') or '')
    if not re.fullmatch(r'\d{8,14}', code): return None
    name = str(raw.get('product_name_es') or raw.get('product_name') or raw.get('generic_name_es') or '').strip()
    if not name: return None
    n = raw.get('nutriments')
    if not isinstance(n, dict): return None
    def number(k, limit):
        v=n.get(k)
        if isinstance(v,bool): return None
        try: v=float(v)
        except (ValueError,TypeError): return None
        return v if math.isfinite(v) and 0 <= v <= limit else None
    kcal=number('energy-kcal_100g',1000)
    if kcal is None:
        kj=number('energy_100g',4184)
        kcal=None if kj is None else kj/4.184
    protein=number('proteins_100g',100)
    if kcal is None or protein is None: return None
    nutrients={'energy-kcal_100g':kcal,'proteins_100g':protein}
    for k in ('carbohydrates_100g','fat_100g'):
        v=number(k,100)
        if v is not None: nutrients[k]=v
    p={'code':code,'nutriments':nutrients}
    for k in ('product_name','product_name_es','generic_name_es','brands','quantity','serving_size','product_quantity_unit','image_front_url','image_url'):
        if isinstance(raw.get(k),str): p[k]=raw[k][:1000]
    for k in ('countries_tags','categories_tags'):
        if isinstance(raw.get(k),list): p[k]=[x[:150] for x in raw[k][:100] if isinstance(x,str)]
    if isinstance(raw.get('product_quantity'),(int,float)) and math.isfinite(raw['product_quantity']): p['product_quantity']=raw['product_quantity']
    return {'barcode':code,'name':name[:300],'brand':str(raw.get('brands') or '')[:300],'search_text':' '.join([name,str(raw.get('product_name') or ''),str(raw.get('brands') or ''), code, ' '.join(p.get('categories_tags',[]))])[:5000],'product':p,'source':'open_food_facts'}

def save(items):
    if not enabled(): return
    rows={r['barcode']:r for item in items if (r:=clean(item))}
    if rows:
        try: rest('ct_catalog_products?on_conflict=barcode',list(rows.values()))
        except Exception as e: log.warning('Catalog write unavailable: %s',type(e).__name__)

def search(tokens):
    if not enabled() or not tokens: return []
    try: return [r['product'] for r in rest('rpc/ct_catalog_search',{'terms':sorted(tokens)}) or []]
    except Exception as e: log.warning('Catalog search unavailable: %s',type(e).__name__); return []

def barcode(code):
    if not enabled(): return None
    try:
        rows=rest('ct_catalog_products?select=product&barcode=eq.'+urllib.parse.quote(code)+'&limit=1')
        return rows[0]['product'] if rows else None
    except Exception as e: log.warning('Catalog barcode unavailable: %s',type(e).__name__); return None


def verify_user(token):
    if not enabled() or not token: return False
    base = os.environ['CATALOG_SUPABASE_URL'].rstrip('/').removesuffix('/rest/v1')
    req = urllib.request.Request(base + '/auth/v1/user', headers={'apikey':os.environ['CATALOG_SERVICE_ROLE_KEY'].strip(),'Authorization':'Bearer '+token})
    try:
        with urllib.request.urlopen(req, timeout=5) as response:
            return bool(json.load(response).get('id'))
    except urllib.error.HTTPError as e:
        if e.code in (401,403): return False
        raise

def contribution(data):
    if not isinstance(data,dict): return None
    name, brand, code = (data.get(k) for k in ('name','brand','barcode'))
    if not all(isinstance(x,str) for x in (name,brand,code)): return None
    if not name.strip() or not brand.strip() or len(name)>300 or len(brand)>300 or not re.fullmatch(r'\d{8,14}',code): return None
    unit=data.get('unit')
    if unit not in ('g','ml'): return None
    nutrients={}
    for key,target,limit in [('kcal','energy-kcal_100g',1000),('protein','proteins_100g',100),('carbs','carbohydrates_100g',100),('fats','fat_100g',100)]:
        value=data.get(key)
        if value is None and key in ('carbs','fats'): continue
        if isinstance(value,bool) or not isinstance(value,(int,float)) or not math.isfinite(value) or not 0<=value<=limit: return None
        nutrients[target]=value
    row=clean({'code':code,'product_name':name.strip(),'brands':brand.strip(),'nutriments':nutrients,'product_quantity_unit':unit})
    if row:
        row['source']='user_contribution'
        row['product']['catalog_source']='user_contribution'
    return row

def save_contribution(row):
    rest('ct_catalog_products?on_conflict=barcode',[row])
    rows=rest('ct_catalog_products?select=product&barcode=eq.'+urllib.parse.quote(row['barcode'])+'&limit=1')
    if not rows: raise RuntimeError('Catalog write not confirmed')
    return rows[0]['product']
