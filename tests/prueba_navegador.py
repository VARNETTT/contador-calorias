from playwright.sync_api import sync_playwright
from pathlib import Path
import os
root=Path(__file__).resolve().parents[1]
html=(root/'index.html').read_text(encoding='utf8')
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('CT_CHROMIUM'))
 for width in (375,1366):
  p=b.new_page(viewport={'width':width,'height':810})
  errors=[]
  p.on('pageerror',lambda e:errors.append(str(e)))
  def route(r):
   u=r.request.url
   if not u.startswith('http://localhost/'):return r.abort()
   f=u.split('/')[-1].split('?')[0]
   if not f:return r.fulfill(body=html,content_type='text/html')
   path=root/f
   if path.is_file():return r.fulfill(path=path)
   r.abort()
  p.route('**/*',route);p.goto('http://localhost/');p.set_default_timeout(3000)
  assert p.evaluate('window.ctAR.count')==5773
  for q in ['alfajor milka','alfajor havanna','leche serenisima','7791875000013','7791875000014','alfajor hava']:
   print(width,q,p.evaluate('(q)=>ctAR.find(q).length',q))
  def el(id):return p.locator('#'+id)
  el('productSearch').fill('alfajor milak')
  el('productSearchSugerenciaAR button').click()
  p.wait_for_function('document.getElementById("productSearchStatus").innerText.includes("Sin respuesta")')
  assert 'Milka' in el('productResults').inner_text()
  el('openMealModal').evaluate('e=>e.click()')
  el('mealDescription').fill('alfajor havana')
  el('mealDescriptionSugerenciaAR button').click()
  target=el('mealProductResults button').filter(has_text='Chocolate Clássico').first
  assert '206,3 kcal por unidad' in target.inner_text()
  target.click()
  assert el('selectedProductUnit').input_value()=='unit' and el('selectedProductWeight').input_value()=='55'
  el('selectedProductAmount').fill('2')
  print(el('selectedProductNutrition').text_content())
  assert '412,5 kcal' in el('selectedProductNutrition').inner_text()
  el('addSelectedProduct').click()
  el('mealForm button[type=submit]').click()
  print('guardado',el('mealError').text_content())
  p.reload()
  print(el('mealList').text_content()[:230])
  assert '412,5 kcal' in el('mealList').text_content()
  p.evaluate("""() => {
    const k='calorietrack_meals_v2', a=JSON.parse(localStorage.getItem(k));
    a[0].products.push({name:"Producto sin datos",calories:0,protein:0,carbs:null,fats:1});
    localStorage.setItem(k,JSON.stringify(a));
  }""")
  p.reload()
  assert 'Carb. sin datos' in el('mealList').text_content() and '15,3 g Grasas' in el('mealList').text_content()
  assert el('totalCarbs').text_content()=='—'
  el('openMealModal').evaluate('e=>e.click()')
  p.evaluate("""() => {
    window.Html5QrcodeSupportedFormats={};
    window.Html5Qrcode=class {
      async start(camera,config,onRead){this.isScanning=true; window.runScan=onRead}
      async stop(){this.isScanning=false}
      clear(){}
    }
  }""")
  el('scanButton').click()
  p.evaluate("window.runScan('7791875000440')")
  assert '206,3 kcal por unidad' in el('scannedProduct').text_content()
  el('mealDescription').fill('alfajor havanna')
  el('mealProductResults button').filter(has_text='Alfajores Mixtos').first.click()
  el('selectedProductUnit').select_option('portion')
  assert el('selectedProductWeight').input_value()=='25'
  el('selectedProductUnit').select_option('unit')
  assert el('selectedProductWeight').input_value()==''
  print('macros, escáner simulado, porción y unidad OK')
  assert not errors,errors
  p.close()
 b.close()
