
/* ============================================
   CALORIETRACK
   SCRIPT CORREGIDO - PARTE 1
   Buscador de alimentos + Agua + Progreso
============================================ */

(() => {
  "use strict";

  /* ============================================
     CONFIGURACIÓN
  ============================================ */

  const $ = id => document.getElementById(id);

  const KEYS = {
    meals: "calorietrack_meals_v2",
    products: "calorietrack_products_v1",
    goal: "calorietrack_goal_v2",
    water: "calorietrack_water_v1",
    steps: "calorietrack_steps_v1"
  };

  const API = "https://world.openfoodfacts.org";
  const AI_API = "https://contador-calorias-yiqx.onrender.com";

  const OFF_FIELDS = [
    "code",
    "product_name",
    "product_name_es",
    "generic_name_es",
    "brands",
    "nutriments",
    "quantity",
    "serving_size",
    "product_quantity",
    "product_quantity_unit",
    "image_front_url",
    "image_url",
    "countries_tags"
  ].join(",");

  /* ============================================
     ALMACENAMIENTO LOCAL
  ============================================ */

  const read = (key, fallback) => {
    try {
      if (window.CTSync?.read) return window.CTSync.read(key, fallback);
      return JSON.parse(
        localStorage.getItem(window.CTSync?.key(key) || key)
      ) ?? fallback;
    } catch {
      return fallback;
    }
  };

  const write = (key, value, change) => {
    try {
      if (window.CTSync?.persist?.(key, value, change)) return true;
      localStorage.setItem(
        window.CTSync?.key(key) || key,
        JSON.stringify(value)
      );
      return true;
    } catch (error) {
      console.error(error);

      alert(
        "No se pudieron guardar los datos. " +
        "Revisá el almacenamiento del navegador."
      );

      return false;
    }
  };

  /* ============================================
     FUNCIONES AUXILIARES
  ============================================ */

  const num = value => {
    if (
      value === "" ||
      value === null ||
      value === undefined
    ) {
      return NaN;
    }

    return Number(
      String(value).replace(",", ".")
    );
  };

  const positive = value =>
    Number.isFinite(num(value)) &&
    num(value) > 0;

  const nonnegative = value =>
    Number.isFinite(num(value)) &&
    num(value) >= 0;

  const fmt = value =>
    Number(value || 0).toLocaleString(
      "es-AR",
      {
        maximumFractionDigits: 1
      }
    );

  const normalize = value =>
    String(value || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

  const uid = () =>
    globalThis.crypto?.randomUUID?.() ||
    `${Date.now()}-${Math.random()
      .toString(36)
      .slice(2)}`;

  const today = () => {
    const date = new Date();

    return [
      date.getFullYear(),
      String(date.getMonth() + 1)
        .padStart(2, "0"),
      String(date.getDate())
        .padStart(2, "0")
    ].join("-");
  };

  function node(tag, className = "", text = "") {
    const el = document.createElement(tag);

    el.className = className;
    el.textContent = text;

    return el;
  }

  function makeButton(text, className, action) {
    const btn = node(
      "button",
      className,
      text
    );

    btn.type = "button";

    btn.addEventListener(
      "click",
      action
    );

    return btn;
  }

  function setText(id, text) {
    const el = $(id);

    if (el) {
      el.textContent = text;
    }
  }

  function safeImage(url) {
    try {
      const parsed = new URL(url);

      return parsed.protocol === "https:"
        ? parsed.href
        : "";
    } catch {
      return "";
    }
  }

  /* ============================================
     ESTADO DE LA APLICACIÓN
  ============================================ */

  let meals = read(KEYS.meals, []);

  let products = read(KEYS.products, []);

  let waterEntries = read(KEYS.water, []);
  let stepsByDate = read(KEYS.steps, {});
  if (!stepsByDate || typeof stepsByDate !== "object" || Array.isArray(stepsByDate)) stepsByDate = {};

  let goal = read(KEYS.goal, {
    calories: 2000,
    protein: 120
  });

  if (!Array.isArray(meals)) {
    meals = [];
  }

  if (!Array.isArray(products)) {
    products = [];
  }

  if (!Array.isArray(waterEntries)) {
    waterEntries = [];
  }

  if (!goal || typeof goal !== "object") {
    goal = {
      calories: 2000,
      protein: 120,
      carbs: 250,
      fats: 67
    };
  }

  let selectedProduct = null;

  let mealProducts = [];

  let pendingImage = "";

  let scanner = null;

  let scannerStarting = false;

  let scanBusy = false;

  
  /* ============================================
     CONTROLES DE BÚSQUEDA
  ============================================ */

  const searchCounters = {
    instant: 0,
    meal: 0,
    main: 0
  };

  let instantTimer = null;
  let mealSearchTimer = null;
  let lastMealOnline = 0;

  /* ============================================
     VENTANAS MODALES
  ============================================ */

  const libraryKey = "calorietrack_food_library_v1";
  let libraryTab = "Recientes";
  let recipeEditor = null;
  const libraryRead = () => { try { return JSON.parse(localStorage.getItem(libraryKey)) || {favorites:[],recipes:[]}; } catch { return {favorites:[],recipes:[]}; } };
  function librarySave(data) { try { localStorage.setItem(libraryKey, JSON.stringify(data)); return true; } catch { alert("No hay espacio suficiente para guardar. Probá una foto más pequeña."); return false; } }
  function favoriteProduct(product) {
    if (!product || !validNutrition(product)) return;
    const data = libraryRead(), key = productKey(product);
    const index = data.favorites.findIndex(p => productKey(p) === key);
    if (index >= 0) data.favorites.splice(index,1); else data.favorites.push({...product});
    if (librarySave(data)) { renderMealRecent(); refreshFavorite(); }
  }
  function refreshFavorite() {
    const btn = $("favoriteSelected");
    if (btn && selectedProduct) btn.textContent = libraryRead().favorites.some(p=>productKey(p)===productKey(selectedProduct)) ? "♥ Quitar favorito" : "♡ Guardar favorito";
  }
  function recipeTotals(items, portions) {
    return Object.fromEntries(["calories","protein","carbs","fats"].map(k=>[k,items.every(i=>nonnegative(i[k])) ? items.reduce((n,i)=>n+num(i[k]),0)/portions : null]));
  }
  function recipeText(t) { return ["calories","protein","carbs","fats"].map((k,i)=>`${["","P · ","C · ","G · "][i]}${t[k]===null?"Sin datos":fmt(t[k])+ (i?" g":" kcal")}`).join(" · "); }
  function startRecipe(items=[], existing=null) {
    recipeEditor = existing ? JSON.parse(JSON.stringify(existing)) : {id:uid(),name:"",portions:1,photo:"",items:JSON.parse(JSON.stringify(items))};
    libraryTab="Recetas"; renderMealRecent();
  }
  function renderMealRecent() {
    const list = $("mealRecentList"); if (!list) return;
    list.replaceChildren(); const data=libraryRead();
    const tabs=node("div","ct-library-tabs");
    for(const tab of ["Recientes","Favoritos","Recetas"]) { const btn=makeButton(tab,"ct-library-tab",()=>{libraryTab=tab;recipeEditor=null;renderMealRecent();}); btn.setAttribute("aria-pressed",String(tab===libraryTab));tabs.append(btn); }
    list.append(tabs);
    if(recipeEditor && libraryTab==="Recetas") { renderRecipeEditor(list); return; }
    const search=node("input","ct-library-search"); search.type="search";search.placeholder="Buscar en "+libraryTab.toLowerCase();search.setAttribute("aria-label",search.placeholder); list.append(search);
    const rows=node("div","ct-library-rows");list.append(rows);
    const recent=[]; const seen=new Set();
    for(const meal of [...meals].reverse()) for(const item of [...(meal.products||[])].reverse()) { const p=products.find(p=>p.id===item.productId)||item.recentProduct; if(p&&validNutrition(p)&&!seen.has(productKey(p))) {seen.add(productKey(p));recent.push(p);} }
    function draw(){ rows.replaceChildren(); const q=normalize(search.value); const entries=libraryTab==="Recetas"?data.recipes:libraryTab==="Favoritos"?data.favorites:recent.slice(0,20);
      for(const entry of entries.filter(e=>normalize(libraryTab==="Recetas"?e.name:productLabel(e)).includes(q))) {
        const card=node("div","ct-library-card"), info=node("div","ct-library-info"), actions=node("div","ct-library-actions");
        if(libraryTab==="Recetas") {
          if(entry.photo && /^data:image\/(jpeg|png|webp);base64,/.test(entry.photo)){const img=node("img","ct-recipe-photo");img.src=entry.photo;img.alt="";card.append(img);}
          info.append(node("strong","",entry.name),node("small","",recipeText(recipeTotals(entry.items,entry.portions))));
          actions.append(makeButton("＋", "ct-library-action",()=>{if(selectedProduct||aiDraft.length||phraseDraft.length){setText("mealError","Confirmá primero el alimento o análisis pendiente.");return;} const count=prompt("¿Cuántas porciones consumiste?","1");if(count===null)return;const n=Number(count.replace(",","."));if(!Number.isFinite(n)||n<=0||n>100){alert("Ingresá una cantidad válida.");return;} const t=recipeTotals(entry.items,entry.portions/n);mealProducts.push({id:uid(),productId:null,name:entry.name,amount:n,unit:"porciones",...t});updatePreview();setText("mealError","");}),makeButton("Editar","ct-library-action",()=>startRecipe([],entry)),makeButton("Duplicar","ct-library-action",()=>{const d=libraryRead();d.recipes.push({...entry,id:uid(),name:entry.name+" (copia)"});if(librarySave(d))renderMealRecent();}),makeButton("Eliminar","ct-library-action",()=>{if(confirm("¿Eliminar esta receta?")){const d=libraryRead();d.recipes=d.recipes.filter(r=>r.id!==entry.id);if(librarySave(d))renderMealRecent();}}));
        } else {info.append(node("strong","",productLabel(entry)),node("small","",`${fmt(entry.kcal)} kcal / 100 ${entry.unit||"g"}`));actions.append(makeButton("＋","ct-library-action",()=>{selectProduct(entry);$("selectedProductPanel")?.scrollIntoView({block:"nearest"});}),makeButton(data.favorites.some(p=>productKey(p)===productKey(entry))?"♥":"♡","ct-library-action",()=>favoriteProduct(entry)));}
        card.append(info,actions);rows.append(card);
      }
      if(!rows.children.length)rows.append(node("p","helper-text","No hay elementos para mostrar."));
    } search.addEventListener("input",draw);draw();
    if(libraryTab==="Recetas")list.append(makeButton("＋ Crear nueva receta","ct-recent-button",()=>startRecipe(mealProducts)));
  }
  function renderRecipeEditor(root){
    const r=recipeEditor; const panel=node("div","ct-recipe-editor");root.append(panel);panel.append(node("h3","","Nueva receta / editar"));
    const field=(label,value,type="text")=>{const l=node("label","ct-recipe-field",label), input=node("input");input.type=type;input.value=value;l.append(input);panel.append(l);return input;};
    const name=field("Nombre",r.name);name.addEventListener("input",()=>r.name=name.value);
    const portions=field("Porciones",r.portions,"number");portions.min="1";portions.max="1000";portions.step="1";
    const photo=field("Fotografía opcional","","file");photo.accept="image/jpeg,image/png,image/webp";
    photo.addEventListener("change",()=>{const f=photo.files[0];if(!f)return;if(!/^image\/(jpeg|png|webp)$/.test(f.type)||f.size>5000000){alert("Elegí una imagen JPG, PNG o WebP de hasta 5 MB.");return;}const reader=new FileReader();reader.onload=()=>{if(recipeEditor!==r)return;const img=new Image();img.onload=()=>{if(recipeEditor!==r)return;const canvas=document.createElement("canvas"),scale=Math.min(1,640/Math.max(img.width,img.height));canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));canvas.getContext("2d").drawImage(img,0,0,canvas.width,canvas.height);r.photo=canvas.toDataURL("image/jpeg",.75);renderMealRecent();};img.src=reader.result;};reader.readAsDataURL(f);});
    if(r.photo){const img=node("img","ct-recipe-photo");img.src=r.photo;img.alt="Foto de receta";panel.append(img,makeButton("Quitar foto","ct-library-action",()=>{r.photo="";renderMealRecent();}));}
    const total=node("p","ct-recipe-total"); const refresh=()=>{total.textContent=recipeText(recipeTotals(r.items,Math.max(1,r.portions||1)));};portions.addEventListener("input",()=>{r.portions=Number(portions.value);refresh();});
    panel.append(node("h3","","Ingredientes"));
    r.items.forEach((item,i)=>{const row=node("div","ct-library-card");row.append(node("span","",`${item.name} · ${fmt(item.amount)} ${item.unit}`),makeButton("Quitar","ct-library-action",()=>{r.items.splice(i,1);renderMealRecent();}));panel.append(row);});
    panel.append(makeButton("Importar ingredientes de la comida actual","ct-recent-button",()=>{r.items=JSON.parse(JSON.stringify(mealProducts));renderMealRecent();}));
    const ingredient=field("Ingrediente manual",""), amount=field("Cantidad (g)","100","number"), kcal=field("Calorías de esa cantidad","","number"), protein=field("Proteínas (g)","","number"), carbs=field("Carbohidratos (g, opcional)","","number"), fats=field("Grasas (g, opcional)","","number");
    panel.append(makeButton("＋ Agregar ingrediente","ct-recent-button",()=>{if(!ingredient.value.trim()||!positive(amount.value)||!nonnegative(kcal.value)||!nonnegative(protein.value)||[carbs,fats].some(x=>x.value!==""&&!nonnegative(x.value))){alert("Revisá los datos del ingrediente.");return;}r.items.push({name:ingredient.value.trim(),amount:num(amount.value),unit:"g",calories:num(kcal.value),protein:num(protein.value),carbs:carbs.value===""?null:num(carbs.value),fats:fats.value===""?null:num(fats.value)});renderMealRecent();}),total);refresh();
    panel.append(makeButton("Guardar receta","ct-recent-button",()=>{if(!r.name.trim()||!Number.isInteger(r.portions)||r.portions<1||r.portions>1000||!r.items.length){alert("Ingresá nombre, porciones válidas y al menos un ingrediente.");return;}const d=libraryRead();d.recipes=d.recipes.filter(x=>x.id!==r.id);d.recipes.push(r);if(librarySave(d)){recipeEditor=null;renderMealRecent();}}),makeButton("Cancelar","ct-library-action",()=>{recipeEditor=null;renderMealRecent();}));
  }

  function openModal(id) {
    const modal = $(id);

    if (!modal) return;

    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");

    document.body.classList.add("modal-open");
    if (id === "mealModal") renderMealRecent();
  }

  function closeModal(id) {
    const modal = $(id);

    if (!modal) return;

    modal.classList.remove("is-open");
    modal.setAttribute("aria-hidden", "true");

    if (!document.querySelector(".modal.is-open")) {
      document.body.classList.remove("modal-open");
    }

    if (id === "mealModal") {
      clearTimeout(mealSearchTimer);
      ++searchCounters.meal;
      stopScanner();
      stopVoiceRecognition();
    }
  }

  /* ============================================
     OPEN FOOD FACTS
     NORMALIZACIÓN DE PRODUCTOS
  ============================================ */

  function productLabel(product) {
    const name = String(
      product.name || ""
    ).trim();

    const brand = String(
      product.brand || ""
    ).trim();

    if (
      brand &&
      !normalize(name).includes(normalize(brand))
    ) {
      return `${name} - ${brand}`;
    }

    return name;
  }

  function productKey(product) {
    return product.barcode
      ? `code:${product.barcode}`
      : `name:${normalize(productLabel(product))}`;
  }

  function validNutrition(product) {
    return (
      nonnegative(product.kcal) &&
      nonnegative(product.protein)
    );
  }

  function fromOFF(raw) {
    if (!raw) return null;

    const n = raw.nutriments || {};

    const name = String(
      raw.product_name_es ||
      raw.product_name ||
      raw.generic_name_es ||
      ""
    ).trim();

    if (!name) return null;

    let kcal = null;

    if (nonnegative(n["energy-kcal_100g"])) {
      kcal = num(n["energy-kcal_100g"]);
    } else if (nonnegative(n.energy_100g)) {
      kcal = num(n.energy_100g) / 4.184;
    }

    const protein = nonnegative(n.proteins_100g)
      ? num(n.proteins_100g)
      : null;
    const carbs = nonnegative(n.carbohydrates_100g) ? num(n.carbohydrates_100g) : null;
    const fats = nonnegative(n.fat_100g) ? num(n.fat_100g) : null;

    const quantityUnit = String(
      raw.product_quantity_unit || ""
    ).toLowerCase();

    return {
      id: uid(),
      name,

      brand: String(raw.brands || "").trim(),

      barcode: String(raw.code || "").trim(),

      kcal,
      protein,
      carbs,
      fats,

      unit: (["ml", "cl", "l"].includes(quantityUnit) ||
        (!quantityUnit && /\d\s*(ml|cl|l)\b/i.test(raw.quantity || raw.serving_size || "")))
        ? "ml"
        : "g",

      portion: 100,
      source: raw.catalog_source === "user_contribution" ? "user_contribution" : "openfoodfacts",

      image: safeImage(
        raw.image_front_url ||
        raw.image_url ||
        ""
      ),

      quantity: String(raw.quantity || ""),

      servingSize: String(raw.serving_size || ""),

      productQuantity: nonnegative(
        raw.product_quantity
      )
        ? num(raw.product_quantity)
        : null,

      unitWeight: null,

      searchCategory: (raw.categories_tags || []).join(" "),
      countries: Array.isArray(raw.countries_tags)
        ? raw.countries_tags
        : []
    };
  }

  /* ============================================
     CONSULTAS A LA API
  ============================================ */

  async function fetchJSON(url, limite = 15000) {
    const controller = new AbortController();

    const timeout = setTimeout(
      () => controller.abort(),
      limite
    );

    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: {
          Accept: "application/json"
        }
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      return await response.json();

    } finally {
      clearTimeout(timeout);
    }
  }

  /* ============================================
     ELIMINAR PRODUCTOS DUPLICADOS
  ============================================ */

  function uniqueProducts(list) {
    const keys = new Set();

    return list.filter(product => {
      const key = productKey(product);

      if (keys.has(key)) {
        return false;
      }

      keys.add(key);
      return true;
    });
  }

  /* ============================================
     BUSCAR PRODUCTOS GUARDADOS
  ============================================ */

  // Catálogo externo separado de los productos personales.
  const offCatalog = new Map();
  const catalogReady = new Promise(resolve => {
    if (!globalThis.indexedDB) { resolve(null); return; }
    try {
      const req = indexedDB.open("calorietrack_off_catalog", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("products", {keyPath:"key"});
      req.onerror = req.onblocked = () => resolve(null);
      req.onsuccess = () => {
        const db = req.result;
        const read = db.transaction("products").objectStore("products").getAll();
        read.onsuccess = () => { for (const row of read.result) if (!offCatalog.has(row.key)) offCatalog.set(row.key,row); resolve(db); };
        read.onerror = () => resolve(db);
      };
    } catch { resolve(null); }
  });
  function rememberOFF(list) {
    const rows = list.filter(p => p && validNutrition(p)).map(product => ({key:productKey(product),product,at:Date.now()}));
    for (const row of rows) offCatalog.set(row.key,row);
    catalogReady.then(db => {
      const excess = [...offCatalog.values()].sort((a,b)=>a.at-b.at).slice(0,Math.max(0,offCatalog.size-5000));
      for (const row of excess) offCatalog.delete(row.key);
      if (!db) return;
      try { const store = db.transaction("products","readwrite").objectStore("products"); for (const row of rows) store.put(row); for (const row of excess) store.delete(row.key); } catch (e) { console.warn("Caché OFF",e); }
    });
  }
  function nearWord(a,b) {
    if (/^\d{8,}$/.test(a)) return a===b;
    if (b.includes(a)) return true;
    if (a.length < 5 || Math.abs(a.length-b.length)>1) return false;
    let i=0,j=0,errors=0;
    while(i<a.length && j<b.length) { if(a[i]===b[j]) {i++;j++;continue;} if(++errors>1)return false; if(a.length>=b.length)i++; if(b.length>=a.length)j++; }
    return errors+(a.length-i)+(b.length-j)<=1;
  }
  function searchTerms(text) {
    const alias = new Map([["alfajores","alfajor"],["yogures","yogur"],["yogurt","yogur"],["galletitas","galletita"],["huevos","huevo"]]);
    return normalize(text).split(/[^a-z0-9]+/).filter(t=>t && !["de","del","la","el","los","las","con","tipo"].includes(t)).map(t=>alias.get(t)||t);
  }
  function matchesSearch(product, terms) {
    const words=searchTerms(`${product.name} ${product.brand} ${product.barcode} ${product.searchCategory || ""}`);
    return terms.every(t=>words.some(w=>nearWord(t,w)));
  }
  const arText = new WeakMap();
  function datosBusqueda(p){
    const key=[p.name,p.brand,p.barcode,p.searchCategory].join(" ");
    const prev=arText.get(p);
    if(prev?.key===key)return prev;
    const data={key,text:normalize([p.name,p.brand,p.barcode].join(" ")),words:searchTerms(key)};
    arText.set(p,data);
    return data;
  }
  function localSearch(query) {
    const terms = searchTerms(query);
    if (!terms.length) return [];
    const regional = (window.ctAR?.find(query)||[]).map(raw=>offCatalog.get("code:"+raw.code)?.product || fromOFF(raw)).filter(Boolean);
    const guardados = uniqueProducts([...products,...Array.from(offCatalog.values(),r=>r.product)])
      .map(product=>{const {text,words}=datosBusqueda(product);return {product,exact:terms.every(t=>text.includes(t)),match:terms.every(t=>words.some(w=>nearWord(t,w)))};})
      .filter(r=>r.match).sort((a,b)=>Number(b.exact)-Number(a.exact)).slice(0,40).map(r=>r.product);
    const personal = new Set(products.map(productKey));
    return uniqueProducts([...guardados.filter(p=>personal.has(productKey(p))),...regional,...guardados]).slice(0,40);
  }

  /* ============================================
     BUSCADOR ONLINE DE ALIMENTOS
  ============================================ */
  const productSearchCache = new Map();
  const pendingProductSearches = new Map();
  const CACHE_DURATION = 10 * 60 * 1000;
  async function searchOFF(query, limite = 15000) {
    const terms = searchTerms(query);

    if (!terms.length) {
      return [];
    }

    // Una sola consulta a nuestro backend; Render consulta Open Food Facts.
    const cacheKey = normalize(query);
const cached = productSearchCache.get(cacheKey);

if (cached && cached.products.length && Date.now() - cached.time < CACHE_DURATION) {
  return cached.products;
}

// Share simultaneous requests for the same text (manual search + suggestions).
    if (pendingProductSearches.has(cacheKey)) {
      return pendingProductSearches.get(cacheKey);
    }
    const requestPromise = (async () => {
      const url = `${AI_API}/api/products/search?q=${encodeURIComponent(query)}`;
      const data = await fetchJSON(url, limite);
    const remote = (Array.isArray(data.products) ? data.products : Array.isArray(data.productos) ? data.productos : []).map(fromOFF).filter(Boolean);

    // Ordenar resultados por coincidencia

    const ranked = uniqueProducts(remote)
      .map(product => {
        const text = normalize(
          productLabel(product)
        );

        const matched = terms.filter(
          term => text.includes(term)
        ).length;

        const allMatch =
          matched === terms.length;

        let score = matched * 20;

        if (allMatch) {
          score += 100;
        }

        if (text.includes(normalize(query))) {
          score += 30;
        }

        if (validNutrition(product)) {
          score += 10;
        }

        if (product.image) {
          score += 5;
        }

        if (
          product.countries.includes("en:argentina")
        ) {
          score += 8;
        }

        return {
          product,
          score,
          allMatch
        };
      });

   const results = ranked
  .filter(result => matchesSearch(result.product, terms))
  .sort((a, b) => b.score - a.score)
  .slice(0, 40)
  .map(result => result.product);

rememberOFF(results);
    if (results.length && !data.warning) productSearchCache.set(cacheKey, { time: Date.now(), products: results });
      // Prevent unlimited growth while keeping recent queries fast.
      if (productSearchCache.size > 60) {
        productSearchCache.delete(productSearchCache.keys().next().value);
      }
      return results;
    })();
    pendingProductSearches.set(cacheKey, requestPromise);
    try {
      return await requestPromise;
    } finally {
      pendingProductSearches.delete(cacheKey);
    }
  }

  /* ============================================
     BUSCAR POR CÓDIGO DE BARRAS
  ============================================ */

  const barcodeCache = new Map();
  async function lookupBarcode(code) {
    await catalogReady;
    const local = products.find(
      product => product.barcode === code
    );

    if (local) {
      barcodeCache.set(code, { at: Date.now(), product: local });
      return local;
    }

    const snapshot = window.ctAR?.find(code)?.find(p=>p.code===code);
    const known = offCatalog.get(`code:${code}`)?.product;
    if (known) return known;
    if(snapshot) return fromOFF(snapshot);
    const data = await fetchJSON(
      `${AI_API}/api/products/barcode/` +
      `${encodeURIComponent(code)}`
    );

    const found = data.status === 1
      ? fromOFF({ ...data.product, code })
      : null;
    if (found) rememberOFF([found]);
    return found;
  }

  
  /* ============================================
     IMÁGENES Y TARJETAS DE PRODUCTOS
  ============================================ */

  function productImage(product) {
    const box = node(
      "div",
      "product-image"
    );

    const url = safeImage(product.image);

    if (!url) {
      box.textContent = "▤";
      return box;
    }

    const image = document.createElement("img");

    image.src = url;
    image.alt = productLabel(product);
    image.loading = "lazy";

    image.onerror = () => {
      box.replaceChildren();
      box.textContent = "▤";
    };

    box.append(image);

    return box;
  }

  /* ============================================
     GUARDAR PRODUCTOS
  ============================================ */

  function storeProduct(product) {
    if (
      !product.name?.trim() ||
      !validNutrition(product)
    ) {
      return false;
    }

    const clean = {
      id: product.id || uid(),

      name: String(product.name).trim(),

      brand: String(
        product.brand || ""
      ).trim(),

      barcode: String(
        product.barcode || ""
      ).trim(),

      kcal: num(product.kcal),

      protein: num(product.protein),
      carbs: nonnegative(product.carbs) ? num(product.carbs) : null,
      fats: nonnegative(product.fats) ? num(product.fats) : null,

      unit: product.unit === "ml"
        ? "ml"
        : "g",

      portion: positive(product.portion)
        ? num(product.portion)
        : 100,

      source: product.source || "manual",

      image: safeImage(product.image),

      quantity: String(
        product.quantity || ""
      ),

      servingSize: String(
        product.servingSize || ""
      ),

      productQuantity: nonnegative(
        product.productQuantity
      )
        ? num(product.productQuantity)
        : null,

      unitWeight: positive(
        product.unitWeight
      )
        ? num(product.unitWeight)
        : null
    };

    const previous = products.slice();

    const index = products.findIndex(
      item =>
        productKey(item) === productKey(clean)
    );

    if (index >= 0) {
      clean.id = products[index].id;
      products[index] = clean;
    } else {
      products.push(clean);
    }

    if (!write(KEYS.products, products)) {
      products = previous;
      return false;
    }

    renderSavedProducts();

    return true;
  }

  /* ============================================
     CREAR TARJETA DE PRODUCTO
  ============================================ */

  function createProductCard(product) {
    const card = node(
      "article",
      "product-card"
    );

    const main = node(
      "div",
      "product-card-main"
    );

    const source = node(
      "span",
      "product-source",
      product.source === "openfoodfacts"
        ? "Open Food Facts"
        : "Mi catálogo"
    );

    const title = node(
      "h3",
      "",
      productLabel(product)
    );

    const info = node(
      "p",
      "",
      validNutrition(product)
        ? `${fmt(product.kcal)} kcal · ` +
          `${fmt(product.protein)} g ` +
          `proteínas por 100 ${product.unit}`
        : "Información nutricional incompleta"
    );

    main.append(
      productImage(product),
      source,
      title,
      info
    );

    const porcion=detalleMedida(product);
    if(porcion) main.append(node("small","ct-porcion",porcion));
    const actions = node(
      "div",
      "product-card-actions"
    );

    if (validNutrition(product)) {
      actions.append(
        makeButton(
          "Seleccionar",
          "button button-primary",
          () => selectProduct(product)
        )
      );

      const alreadySaved = products.some(
        item =>
          productKey(item) === productKey(product)
      );

      if (!alreadySaved) {
        actions.append(
          makeButton(
            "Guardar",
            "button button-outline",
            () => {
              if (storeProduct(product)) {
                source.textContent = "Mi catálogo";
              }
            }
          )
        );
      }
    } else {
      actions.append(
        makeButton(
          "Completar datos",
          "button button-outline",
          () => openProductForm(
            product.barcode,
            product
          )
        )
      );
    }

    card.append(main, actions);

    return card;
  }

  /* ============================================
     MOSTRAR RESULTADOS DE BÚSQUEDA
  ============================================ */

  function renderProductResults(id, list) {
    const root = $(id);

    if (!root) return;

    root.replaceChildren();

    if (!list.length) {
      root.append(
        node(
          "p",
          "helper-text",
          "No se encontraron productos."
        )
      );

      return;
    }

    list.forEach(product => {
      if (id === "mealProductResults") {
        const item = createInstantItem(product, true);
        root.append(item);
      } else root.append(createProductCard(product));
    });
  }

  /* ============================================
     MOSTRAR PRODUCTOS GUARDADOS
  ============================================ */

  function renderSavedProducts() {
    const root = $("savedProductsList");

    if (!root) return;

    root.replaceChildren();

    if (!products.length) {
      root.append(
        node(
          "p",
          "helper-text",
          "Todavía no guardaste productos."
        )
      );

      return;
    }

    products
      .slice()
      .reverse()
      .forEach(product => {
        const card = createProductCard(product);

        const actions = card.querySelector(
          ".product-card-actions"
        );

        actions.append(
          makeButton(
            "Eliminar",
            "button button-outline",
            () => {
              const confirmed = confirm(
                `¿Eliminar ${productLabel(product)}?`
              );

              if (!confirmed) return;

              const previous = products.slice();

              products = products.filter(
                item => item.id !== product.id
              );

              if (
                !write(
                  KEYS.products,
                  products
                )
              ) {
                products = previous;
                return;
              }

              renderSavedProducts();
            }
          )
        );

        root.append(card);
      });
  }

  /* ============================================
     BÚSQUEDA MANUAL DE PRODUCTOS
  ============================================ */

  async function searchProducts(inMeal = false) {
    if (inMeal) clearTimeout(mealSearchTimer);
    const inputId = inMeal
      ? "mealDescription"
      : "productSearch";

    const resultsId = inMeal
      ? "mealProductResults"
      : "productResults";

    const statusId = inMeal
      ? "mealProductSearchStatus"
      : "productSearchStatus";

    const kind = inMeal ? "meal" : "main";

    const input = $(inputId);
    if (!input) return;

    const query = input.value.trim();

    if (query.length < 2) {
      setText(
        statusId,
        "Escribí al menos dos caracteres."
      );
      return;
    }

    const sequence = ++searchCounters[kind];

    await catalogReady;
    if (sequence !== searchCounters[kind]) return;
    const local = localSearch(query);
    if (inMeal && typeof PHRASE_FOODS !== "undefined") {
      const generic = PHRASE_FOODS.find(f=>normalize(f[0])===normalize(query));
      if (generic) local.unshift({id:uid(),name:generic[1],brand:"",barcode:"",kcal:generic[2],protein:generic[3],portion:generic[4],unit:generic[5],source:"local",countries:[]});
    }
    renderProductResults(resultsId, local);

    setText(
      statusId,
      local.length ? "Resultados locales · ampliando búsqueda..." : "Buscando productos..."
    );

    try {
      if (inMeal) lastMealOnline = Date.now();
      let remote;
      try {
        remote = await searchOFF(query);
      } catch (err) {
        const transitorio = err.name === "AbortError" || /^HTTP (502|503|504)$/.test(err.message);
        if (!transitorio || navigator.onLine === false) throw err;
        if (sequence !== searchCounters[kind]) return;
        setText(statusId, local.length
          ? "Ya podés elegir un resultado local. Reintentando la búsqueda en línea…"
          : "El servidor está demorando. Reintentando…");
        await new Promise(resolve=>setTimeout(resolve,1500));
        if (sequence !== searchCounters[kind] || input.value.trim() !== query) return;
        remote = await searchOFF(query, 45000);
      }

      if (sequence !== searchCounters[kind]) {
        return;
      }

      const actualizados=new Map(remote.map(p=>[productKey(p),p]));
      const personales=new Set(products.map(productKey));
      const combined=uniqueProducts([
        ...local.map(p=>personales.has(productKey(p))?p:actualizados.get(productKey(p))||p),
        ...remote
      ]);

      renderProductResults(
        resultsId,
        combined
      );

      setText(
        statusId,
        combined.length ? `${combined.length} productos encontrados.` : "No hay coincidencias. Probá con la marca o el nombre por separado."
      );

    } catch (error) {
      console.error(error);

      if (sequence !== searchCounters[kind]) {
        return;
      }

      setText(
        statusId,
        local.length
          ? "Mostrando resultados locales. Sin respuesta en línea. Podés elegir un producto o volver a buscar."
          : "No se pudo completar la búsqueda online."
      );
    }
  }

  /* ============================================
     SUGERENCIAS AUTOMÁTICAS
  ============================================ */

  function createInstantItem(product, commercial = false) {
    const item = makeButton(
      "",
      "instant-food-item",
      () => {
        // Evitar duplicar el alimento seleccionado
        // al guardar la comida.

        if (commercial) {
          clearTimeout(mealSearchTimer); ++searchCounters.meal;
          $("mealDescription").value = "";
          $("mealDescription").dispatchEvent(new Event("change"));
          $("mealProductResults").replaceChildren();
          setText("mealProductSearchStatus", "");
        } else $("mealDescription").value = "";

        $("instantFoodResults")
          .replaceChildren();

        clearTimeout(instantTimer);

        ++searchCounters.instant;

        selectProduct(product);
        updatePreview();
      }
    );

    const imageBox = node(
      "div",
      "instant-food-image"
    );

    const url = safeImage(product.image);

    if (url) {
      const image = document.createElement("img");

      image.src = url;
      image.alt = productLabel(product);
      image.loading = "lazy";

      image.onerror = () => {
        imageBox.replaceChildren();
        imageBox.textContent = "▤";
      };

      imageBox.append(image);

    } else {
      imageBox.textContent = "▤";
    }

    const info = node(
      "div",
      "instant-food-info"
    );

    info.append(
      node(
        "strong",
        "",
        productLabel(product)
      ),

      node(
        "span",
        "",
        validNutrition(product)
          ? `${fmt(product.kcal)} kcal · ` +
            `${fmt(product.protein)} g proteína / 100 ${product.unit}`
          : "Datos nutricionales incompletos"
      )
    );

    const porcion=detalleMedida(product);
    if(porcion) info.append(node("small","ct-porcion",porcion));
    item.append(
      imageBox,
      info,
      node(
        "span",
        "instant-food-add",
        "+"
      )
    );

    return item;
  }

  /* ============================================
     MOSTRAR SUGERENCIAS
  ============================================ */

  function renderInstantResults(list, message = "") {
    const root = $("instantFoodResults");

    if (!root) return;

    root.replaceChildren();

    if (message) {
      root.append(
        node(
          "p",
          "instant-food-loading",
          message
        )
      );
    }

    list.slice(0, 12).forEach(product => {
      root.append(
        createInstantItem(product)
      );
    });
  }

  /* ============================================
     CONSULTAR SUGERENCIAS ONLINE
  ============================================ */

  async function instantSearch(query) {
    const sequence = ++searchCounters.instant;

    const local = localSearch(query);

    renderInstantResults(
      local,
      "Buscando productos..."
    );

    try {
      const remote = await searchOFF(query);

      if (sequence !== searchCounters.instant) {
        return;
      }

      const results = uniqueProducts([
        ...local,
        ...remote
      ]);

      renderInstantResults(
        results,
        results.length
          ? ""
          : "No encontramos productos. Probá otra marca o nombre."
      );

    } catch (error) {
      console.error(error);

      if (sequence !== searchCounters.instant) {
        return;
      }

      renderInstantResults(
        local,
        local.length
          ? "Mostrando productos guardados."
          : "No se pudo consultar Open Food Facts."
      );
    }
  }

  /* ============================================
     DETECTAR LO QUE ESCRIBE EL USUARIO
  ============================================ */

  // Sugerencias en el campo principal: local al instante, online con pausa.
  // Evitamos consultar frases completas y respetamos el límite de OFF.
  let lastInstantOnlineAt = 0;
  function handleInstantInput() {
    clearTimeout(instantTimer);
    const sequence = ++searchCounters.instant;
    const input = $("mealDescription");
    if (!input) return;
    const text = input.value.trim();
    updatePreview();
    if (text.length < 3) {
      $("instantFoodResults")?.replaceChildren();
    clearTimeout(mealSearchTimer); ++searchCounters.meal; $("mealProductResults")?.replaceChildren(); setText("mealProductSearchStatus", "");
      return;
    }
    $("instantFoodResults")?.replaceChildren();
    clearTimeout(mealSearchTimer); ++searchCounters.meal; $("mealProductResults")?.replaceChildren(); setText("mealProductSearchStatus", "");
  }
  function selectProduct(product) {
    if (!product) return;

    if (!validNutrition(product)) {
      openProductForm(
        product.barcode || "",
        product
      );
      return;
    }

    selectedProduct = product;
    refreshFavorite();

    const panel = $("selectedProductPanel");

    if (panel) {
      panel.hidden = false;
    }

    setText(
      "selectedProductName",
      productLabel(product)
    );

    const amountInput = $("selectedProductAmount");

    if (amountInput) {
      const defaultAmount = positive(product.portion)
        ? num(product.portion)
        : 100;

      amountInput.value = defaultAmount;

      amountInput.min = "0.1";
      amountInput.step = "any";

      const label = document.querySelector(
        'label[for="selectedProductAmount"]'
      );

      if (label) {
        label.textContent =
          `Cantidad consumida (${product.unit})`;
      }
    }

    configureConsumptionUnits(product);
    updateSelectedProductNutrition();

    // Abrir el registro de comidas cuando
    // se selecciona un producto del catálogo.

    openModal("mealModal");

    updatePreview();
  }

  // La tabla nutricional está expresada por 100 g o por 100 ml.
  // No inferimos el peso de una galletita a partir del peso total del paquete.
  // No inferir el peso de una unidad a partir del contenido del envase.
  function medida(p) {
    if (positive(p.unitWeight)) return {porcion:num(p.unitWeight),unidad:null};
    const s=String(p.servingSize||'').trim().toLowerCase().replace(/(\d),(\d)/g,'$1.$2');
    if (!s || /[–—+×-]|\d\s*(?:x|\/|a)\s*\d/.test(s)) return null;
    const matches=[...s.matchAll(/(?:^|[\s(])(\d+(?:\.\d+)?)\s*(g|ml)\b/g)];
    if(matches.length!==1 || matches[0][2]!==p.unit)return null;
    const porcion=Number(matches[0][1]);
    if(!(porcion>0 && porcion<=2000))return null;
    const unidad=/^(?:1|una?|one)\s+(?:unidad(?:\/piece)?|alfajor|galletita|galleta|rebanada|pieza|barra|barrita|piece|cookie)\s*\(?\s*\d+(?:\.\d+)?\s*(?:g|ml)\s*\)?$/i.test(s);
    return {porcion,unidad:unidad?porcion:null};
  }
  function detalleMedida(p) {
    if(!validNutrition(p))return '';
    const m=medida(p);
    if(!m || (!m.unidad && m.porcion===100))return '';
    const cantidad=m.unidad||m.porcion;
    return fmt(p.kcal*cantidad/100)+' kcal por '+(m.unidad?'unidad':'porción')+' ('+fmt(cantidad)+' '+p.unit+')';
  }

  function configureConsumptionUnits(product) {
    const select = $("selectedProductUnit");
    if (!select) return;
    select.querySelector('[value="g"]').hidden = product.unit !== "g";
    select.querySelector('[value="ml"]').hidden = product.unit !== "ml";
    select.querySelector('[value="l"]').hidden = product.unit !== "ml";
    select.value = product.unit;
    if(medida(product)?.unidad) select.value="unit";
    syncConsumptionUnits();
  }

  function syncConsumptionUnits() {
    if (!selectedProduct) return;
    const unit = $("selectedProductUnit")?.value || selectedProduct.unit;
    const weight=$("selectedProductWeight");
    const m=medida(selectedProduct);
    if(weight)weight.value=(unit==="unit"?m?.unidad:m?.porcion)||"";
    const group = $("selectedProductWeightGroup");
    if (group) group.hidden = unit !== "unit" && unit !== "portion";
    const label = document.querySelector('label[for="selectedProductAmount"]');
    if (label) label.textContent = unit === "unit" ? "Cantidad de unidades" : unit === "portion" ? "Cantidad de porciones" : "Cantidad consumida";
    setText("selectedProductWeightSuffix", `${selectedProduct.unit} por ${unit === "portion" ? "porción" : "unidad"}`);
    setText("selectedProductWeightHint", unit === "unit" ? "Ingresá el peso de una galletita/unidad según el envase; no el peso total del paquete." : "Ingresá el peso o volumen de una porción según la etiqueta.");
    const input = $("selectedProductAmount");
    if (input) input.value = unit === "unit" || unit === "portion" ? "1" : unit === "l" ? "0.25" : String(positive(selectedProduct.portion) ? selectedProduct.portion : 100);
    updateSelectedProductNutrition(); updatePreview();
  }

  function consumedAmount() {
    if (!selectedProduct) return null;
    const count = num($("selectedProductAmount")?.value);
    if (!positive(count)) return null;
    const unit = $("selectedProductUnit")?.value || selectedProduct.unit;
    if (unit === "l") return count * 1000;
    if (unit === "unit" || unit === "portion") {
      const each = num($("selectedProductWeight")?.value);
      return positive(each) ? count * each : null;
    }
    return count;
  }

  /* ============================================
     CÁLCULO NUTRICIONAL POR CANTIDAD
  ============================================ */

  function calculateProductNutrition(
    product,
    amount
  ) {
    if (
      !product ||
      !validNutrition(product) ||
      !positive(amount)
    ) {
      return {
        calories: 0,
        protein: 0
      };
    }

    const factor = num(amount) / 100;

    return {
      calories: num(product.kcal) * factor,
      protein: num(product.protein) * factor,
      carbs: nonnegative(product.carbs) ? num(product.carbs) * factor : null,
      fats: nonnegative(product.fats) ? num(product.fats) * factor : null
    };
  }

  /* ============================================
     MOSTRAR CALORÍAS Y PROTEÍNAS
     DEL PRODUCTO SELECCIONADO
  ============================================ */

  function updateSelectedProductNutrition() {
    if (!selectedProduct) {
      setText(
        "selectedProductNutrition",
        ""
      );
      return;
    }

    const amountInput = $("selectedProductAmount");

    const amount = consumedAmount();

    if (!positive(amount)) {
      setText(
        "selectedProductNutrition",
        "Ingresá una cantidad válida y, para unidades o porciones, el peso de cada una según el envase."
      );
      return;
    }

    const nutrition = calculateProductNutrition(
      selectedProduct,
      amount
    );

    const tipo=$("selectedProductUnit")?.value || selectedProduct.unit;
    const cantidad=num(amountInput?.value);
    const etiqueta=tipo==="unit" ? (cantidad===1?"unidad":"unidades") : tipo==="portion" ? (cantidad===1?"porción":"porciones") : tipo;
    const peso=tipo===selectedProduct.unit?"":` (${fmt(amount)} ${selectedProduct.unit})`;
    setText(
      "selectedProductNutrition",
      `${fmt(cantidad)} ${etiqueta}${peso} · ` +
      `${fmt(nutrition.calories)} kcal · ` +
      `${fmt(nutrition.protein)} g de proteínas`
    );
  }

  /* ============================================
     AGREGAR PRODUCTO A LA COMIDA
  ============================================ */

  function addSelectedProductToMeal() {
    if (!selectedProduct) {
      return;
    }

    const amountInput = $("selectedProductAmount");

    const amount = consumedAmount();

    if (!positive(amount)) {
      setText(
        "mealError",
        "Ingresá la cantidad y el peso de cada unidad o porción (según el envase)."
      );
      return;
    }

    const nutrition = calculateProductNutrition(
      selectedProduct,
      amount
    );

    mealProducts.push({
      id: uid(),

      productId: selectedProduct.id,
      recentProduct: { ...selectedProduct, image: "" },

      name: productLabel(selectedProduct),

      amount,

      unit: selectedProduct.unit,

      calories: nutrition.calories,

      protein: nutrition.protein,
      carbs: nutrition.carbs,
      fats: nutrition.fats
    });

    selectedProduct = null;

    const panel = $("selectedProductPanel");

    if (panel) {
      panel.hidden = true;
    }

    const description = $("mealDescription");

    if (description) {
      description.value = "";
    }

    $("instantFoodResults")?.replaceChildren();
    clearTimeout(mealSearchTimer); ++searchCounters.meal; $("mealProductResults")?.replaceChildren(); setText("mealProductSearchStatus", "");

    setText("mealError", "");

    updatePreview();
  }

  /* ============================================
     TOTALES DE PRODUCTOS AGREGADOS
  ============================================ */

  function calculateMealProducts() {
    return mealProducts.reduce(
      (total, item) => {
        total.calories += Number(
          item.calories || 0
        );

        total.protein += Number(item.protein || 0);
        if (nonnegative(item.carbs)) { total.carbs += num(item.carbs); total.carbCount++; }
        if (nonnegative(item.fats)) { total.fats += num(item.fats); total.fatCount++; }
        return total;
      },
      {
        calories: 0,
        protein: 0,
        carbs: 0, fats: 0, carbCount: 0, fatCount: 0
      }
    );
  }

  /* ============================================
     REINICIAR PRODUCTOS DE LA COMIDA
  ============================================ */

  function resetMealProducts() {
    mealProducts = [];

    selectedProduct = null;

    const panel = $("selectedProductPanel");

    if (panel) {
      panel.hidden = true;
    }

    const amountInput = $("selectedProductAmount");

    if (amountInput) {
      amountInput.value = 100;
    }

    setText(
      "selectedProductNutrition",
      ""
    );

    $("instantFoodResults")?.replaceChildren();
    clearTimeout(mealSearchTimer); ++searchCounters.meal; $("mealProductResults")?.replaceChildren(); setText("mealProductSearchStatus", "");

    updatePreview();
  }

  /* ============================================
     RESUMEN NUTRICIONAL DE LA COMIDA
  ============================================ */

  function updatePreview() {
    const preview = $("estimatePreview");

    if (!preview) return;

    const totals = calculateMealProducts();

    let calories = totals.calories;
    let protein = totals.protein;

    // Si hay un producto seleccionado pero todavía
    // no fue agregado, mostrar su aporte estimado.

    if (selectedProduct) {
      const amount = consumedAmount();

      if (positive(amount)) {
        const selectedNutrition =
          calculateProductNutrition(
            selectedProduct,
            amount
          );

        calories += selectedNutrition.calories;
        protein += selectedNutrition.protein;
      }
    }

    const hasProducts =
      mealProducts.length > 0 ||
      selectedProduct !== null;

    preview.hidden = !hasProducts;

    if (!hasProducts) return;

    setText(
      "previewCalories",
      `${fmt(calories)} kcal`
    );

    setText(
      "previewProtein",
      `${fmt(protein)} g`
    );

    const details = mealProducts.map(
      item =>
        `${item.name}: ${fmt(item.amount)} ${item.unit}`
    );

    if (selectedProduct) {
      details.push(
        `${productLabel(selectedProduct)} (sin agregar)`
      );
    }

    setText(
      "previewDetails",
      details.join(" · ")
    );

    updateSelectedProductNutrition();
  }

  /* ============================================
     GUARDAR COMIDA
  ============================================ */

  function saveMeal(event) {
    event.preventDefault();

    const type = $("mealType")?.value || "Colación";

    const description = String(
      $("mealDescription")?.value || ""
    ).trim();

    if (selectedProduct) {
      setText(
        "mealError",
        "Tenés un producto seleccionado. " +
        "Presioná 'Agregar alimento' antes de guardar."
      );
      return;
    }

    if (aiDraft.length || phraseDraft.length) {
      setText("mealError", "Confirmá los ingredientes del análisis antes de guardar la comida.");
      return;
    }

    if (!mealProducts.length) {
      setText(
        "mealError",
        description
          ? "Seleccioná un alimento de las sugerencias " +
            "y agregá la cantidad consumida."
          : "Agregá al menos un alimento."
      );
      return;
    }

    const totals = calculateMealProducts();

    const meal = {
      id: uid(),

      date: today(),

      timestamp: new Date().toISOString(),

      type,

      description: mealProducts
        .map(item => item.name)
        .join(", "),

      products: mealProducts.map(
        item => ({ ...item })
      ),

      calories: totals.calories,

      protein: totals.protein,
      carbs: totals.carbCount === mealProducts.length ? totals.carbs : null,
      fats: totals.fatCount === mealProducts.length ? totals.fats : null
    };

    const previous = meals.slice();

    meals.push(meal);

    if (!write(KEYS.meals, meals, { add: meal })) {
      meals = previous;
      return;
    }

    $("mealForm")?.reset();

    resetMealProducts();
    resetAnalysisReview();

    setText("mealError", "");

    closeModal("mealModal");

    renderMeals();
    renderDashboard();
  }

  /* ============================================
     ELIMINAR COMIDA
  ============================================ */

  function deleteMeal(id) {
    const meal = meals.find(
      item => item.id === id
    );

    if (!meal) return;

    const confirmed = confirm(
      "¿Querés eliminar esta comida del registro?"
    );

    if (!confirmed) return;

    const previous = meals.slice();

    meals = meals.filter(
      item => item.id !== id
    );

    if (!write(KEYS.meals, meals, { remove: id })) {
      meals = previous;
      return;
    }

    renderMeals();
    renderDashboard();
  }

  /* ============================================
     COMIDAS REGISTRADAS HOY
  ============================================ */

  function getTodayMeals() {
    const currentDate = today();

    return meals.filter(
      meal => meal.date === currentDate
    );
  }

  /* ============================================
     CREAR TARJETA DE COMIDA
  ============================================ */

  function visibleMeal(meal) {
    if (!Array.isArray(meal.products) || !meal.products.length) return meal;
    const shown={...meal};
    for(const key of ["carbs","fats"]){
      shown[key]=meal.products.every(p=>nonnegative(p?.[key]))
        ? meal.products.reduce((sum,p)=>sum+num(p[key]),0) : null;
    }
    return shown;
  }
  function createMealCard(meal) {
    const card = node("article", "meal-item meal-card-v2");
    const typeName = String(meal.type || "Comida");
    const main = node("div", "meal-card-main");
    main.append(node("h3", "meal-card-name", meal.description || "Comida registrada"));
    const chips = node("div", "meal-card-macros");
    const macros = [
      ["calories", "♨", `${fmt(meal.calories)} kcal`, true],
      ["protein", "✦", `${fmt(meal.protein)} g Prot.`, true],
      ["carbs", "◈", nonnegative(meal.carbs) ? `${fmt(meal.carbs)} g Carb.` : "Carb. sin datos", nonnegative(meal.carbs)],
      ["fats", "◉", nonnegative(meal.fats) ? `${fmt(meal.fats)} g Grasas` : "Grasas sin datos", nonnegative(meal.fats)]
    ];
    macros.forEach(([key,icon,label,known]) => {
      const chip=node("span", `meal-macro-chip meal-macro-${key}${known?"":" meal-macro-unknown"}`);
      chip.append(node("span", "meal-macro-icon", icon), document.createTextNode(label));
      chips.append(chip);
    });
    main.append(chips);
    const actions = node("div", "meal-item-actions meal-card-actions");
    const remove = makeButton("×", "meal-delete-v2", () => deleteMeal(meal.id));
    remove.setAttribute("aria-label", `Eliminar ${meal.description || typeName}`);
    remove.title = "Eliminar registro";
    actions.append(makeButton("Guardar receta", "ct-library-action", () => { openModal("mealModal"); startRecipe(meal.products || []); }), remove);
    card.append(main, actions);
    return card;
  }

  function renderMealDaySummary(todayMeals) {
    const root = $("mealDaySummary");
    if (!root) return;
    root.replaceChildren();
    if (!todayMeals.length) { root.hidden=true; return; }
    root.hidden=false;
    const sum = key => todayMeals.reduce((total, meal) => {
      const value = Number(meal[key]);
      return total + (Number.isFinite(value) && value >= 0 ? value : 0);
    }, 0);
    const summaryTitle=node("div", "meal-summary-title");
    const summaryIcon=node("span", "meal-summary-icon", "▥");
    summaryIcon.setAttribute("aria-hidden", "true");
    const titleText=node("div", "meal-summary-title-text");
    titleText.append(node("strong", "", "Total del día"), node("span", "", `${todayMeals.length} ${todayMeals.length===1?"comida registrada":"comidas registradas"}`));
    summaryTitle.append(summaryIcon,titleText);
    root.append(summaryTitle);
    const stats=node("div", "meal-summary-stats");
    const entries=[
      ["♨", `${fmt(sum("calories"))} kcal`, "Calorías"],
      ["✦", `${fmt(sum("protein"))} g`, "Proteínas"],
      ["◈", todayMeals.every(m=>nonnegative(m.carbs)) ? `${fmt(sum("carbs"))} g` : "—", "Carbohidratos"],
      ["◉", todayMeals.every(m=>nonnegative(m.fats)) ? `${fmt(sum("fats"))} g` : "—", "Grasas"]
    ];
    entries.forEach(([icon,value,label])=>{
      const item=node("div", "meal-summary-stat");
      item.append(node("span", "meal-summary-stat-icon", icon));
      const detail=node("div", "meal-summary-stat-detail");
      detail.append(node("strong", "", value),node("span", "", label));
      item.append(detail);stats.append(item);
    });
    root.append(stats);
    if (!todayMeals.every(m=>nonnegative(m.carbs)&&nonnegative(m.fats))) {
      root.append(node("p", "meal-summary-note", "— indica que faltan datos para calcular el total."));
    }
  }

  /* ============================================
     MOSTRAR HISTORIAL DE COMIDAS
  ============================================ */

  function renderMeals() {
    const root = $("mealList");

    if (!root) return;

    root.replaceChildren();

    const todayMeals = getTodayMeals().map(visibleMeal);
    renderMealDaySummary(todayMeals);

    const groups = [["Desayuno","☕"],["Almuerzo","☀"],["Merienda","◕"],["Cena","☾"]];
    const primary = new Set(groups.map(([name]) => name));
    const extra = todayMeals.filter(meal => !primary.has(meal.type));
    if (extra.length) groups.push(["Colación","◇"]);
    for (const [name, icon] of groups) {
      const list = name === "Colación" ? extra : todayMeals.filter(meal => meal.type === name);
      const group = node("section", "ct-meal-group");
      group.setAttribute("data-period", name);
      const row = node("div", "ct-meal-row");
      const symbol = node("span", "ct-meal-icon", icon);
      symbol.setAttribute("aria-hidden", "true");
      const label = node("div", "ct-meal-label");
      label.append(node("strong", "", name), node("small", "", list.length ? `${list.length} ${list.length === 1 ? "registro" : "registros"}` : "Sin registros"));
      const total = node("span", "ct-period-total", `${fmt(list.reduce((sum, meal) => sum + (nonnegative(meal.calories) ? num(meal.calories) : 0), 0))} kcal`);
      const add = makeButton("+", "ct-meal-add", () => {
        $("openMealModal")?.click();
        const type = $("mealType");
        if (type) type.value = name;
      });
      add.setAttribute("aria-label", `Registrar ${name}`);
      row.append(symbol, label, total, add);
      group.append(row);
      list.slice().reverse().forEach(meal => group.append(createMealCard(meal)));
      root.append(group);
    }
  }

  /* ============================================
     TOTALES NUTRICIONALES DEL DÍA
  ============================================ */

  function getDailyTotals() {
    const todayMeals = getTodayMeals();

    return todayMeals.reduce(
      (totals, meal) => {
        totals.calories += nonnegative(meal.calories) ? num(meal.calories) : 0;

        totals.protein += nonnegative(meal.protein) ? num(meal.protein) : 0;
        if (Array.isArray(meal.products) && meal.products.length) {
          for (const item of meal.products) {
            totals.foodCount++;
            if (nonnegative(item.carbs)) { totals.carbs += num(item.carbs); totals.carbCount++; }
            if (nonnegative(item.fats)) { totals.fats += num(item.fats); totals.fatCount++; }
          }
        } else {
          totals.foodCount++;
          if(nonnegative(meal.carbs)){totals.carbs+=num(meal.carbs);totals.carbCount++;}
          if(nonnegative(meal.fats)){totals.fats+=num(meal.fats);totals.fatCount++;}
        }
        totals.meals += 1;

        return totals;
      },
      {
        calories: 0,
        protein: 0,
        carbs: 0, fats: 0, carbCount: 0, fatCount: 0, foodCount: 0,
        meals: 0
      }
    );
  }

  /* ============================================
     DASHBOARD Y PROGRESO NUTRICIONAL
  ============================================ */

  function getCalorieGoal() {
    const value = num(goal.calories);

    return positive(value) ? value : 2000;
  }

  function getProteinGoal() {
    const value = num(goal.protein);

    return positive(value) ? value : 120;
  }

  /* ============================================
     PORCENTAJE DE PROGRESO
  ============================================ */

  function calculateProgress(consumed, target) {
    if (!positive(target)) return 0;

    return Math.max(
      0,
      Math.min(
        (Number(consumed) / Number(target)) * 100,
        100
      )
    );
  }

  /* ============================================
     ACTUALIZAR INDICADORES CIRCULARES
  ============================================ */

  function updateCircularProgress(
    element,
    consumed,
    target
  ) {
    if (!element) return;

    const percentage = calculateProgress(
      consumed,
      target
    );

    element.style.setProperty(
      "--progress",
      `${percentage}%`
    );

    element.style.setProperty(
      "--progress-value",
      percentage
    );

    element.dataset.progress = String(
      Math.round(percentage)
    );

    element.setAttribute(
      "role",
      "progressbar"
    );

    element.setAttribute(
      "aria-valuemin",
      "0"
    );

    element.setAttribute(
      "aria-valuemax",
      "100"
    );

    element.setAttribute(
      "aria-valuenow",
      String(Math.round(percentage))
    );

    // Compatible con anillos SVG.

    const circle = element.matches("circle")
      ? element
      : element.querySelector(
          ".progress-ring-circle, .ring-progress, circle[data-progress]"
        );

    if (circle) {
      const radius = num(
        circle.getAttribute("r")
      );

      if (positive(radius)) {
        const circumference =
          2 * Math.PI * radius;

        circle.style.strokeDasharray =
          String(circumference);

        circle.style.strokeDashoffset =
          String(
            circumference *
            (1 - percentage / 100)
          );
      }
    }

    // Compatible con anillos hechos con CSS.

    if (
      !circle &&
      element.classList.contains("progress-ring")
    ) {
      element.style.background =
        `conic-gradient(` +
        `var(--ring-color, #22c55e) ` +
        `${percentage}%, ` +
        `var(--ring-track, #e5e7eb) ` +
        `${percentage}% 100%)`;
    }
  }

  /* ============================================
     BUSCAR ANILLOS DEL DASHBOARD
  ============================================ */

  function findProgressRing(type) {
    const selectors = {
      calories: [
        "#calorieRing",
        "#caloriesRing",
        "#calorieProgressRing",
        '[data-ring="calories"]',
        '[data-progress-type="calories"]'
      ],

      protein: [
        "#proteinRing",
        "#proteinProgressRing",
        '[data-ring="protein"]',
        '[data-progress-type="protein"]'
      ],

      water: [
        "#waterRing",
        "#waterProgressRing",
        '[data-ring="water"]',
        '[data-progress-type="water"]'
      ]
    };

    for (const selector of selectors[type] || []) {
      const element = document.querySelector(
        selector
      );

      if (element) return element;
    }

    return null;
  }

  /* ============================================
     MOSTRAR FECHA ACTUAL
  ============================================ */

  function updateTodayLabel() {
    const date = new Date();

    const formatted = date.toLocaleDateString(
      "es-AR",
      {
        weekday: "long",
        day: "numeric",
        month: "long"
      }
    );

    setText(
      "todayLabel",
      formatted.charAt(0).toUpperCase() +
      formatted.slice(1)
    );
  }

  /* ============================================
     ACTUALIZAR DASHBOARD
  ============================================ */

  function renderDashboard() {
    const totals = getDailyTotals();

    const calorieGoal = getCalorieGoal();
    const proteinGoal = getProteinGoal();
    renderMacroRings(totals);

    const remainingCalories = Math.max(
      0,
      calorieGoal - totals.calories
    );

    const caloriePercentage = calculateProgress(
      totals.calories,
      calorieGoal
    );

    const proteinPercentage = calculateProgress(
      totals.protein,
      proteinGoal
    );

    /* ------------------------------------------
       TEXTOS DE CALORÍAS
    ------------------------------------------ */

    setText(
      "dailyConsumedCalories",
      fmt(totals.calories)
    );

    setText(
      "dailyTargetCalories",
      fmt(calorieGoal)
    );

    setText(
      "dailyRemainingCalories",
      fmt(remainingCalories)
    );

    setText(
      "progressGoalLabel",
      `${fmt(calorieGoal)} kcal`
    );

    /* ------------------------------------------
       TEXTOS DE PROTEÍNAS
    ------------------------------------------ */

    setText(
      "totalProtein",
      `${fmt(totals.protein)} g`
    );

    setText(
      "dailyProtein",
      fmt(totals.protein)
    );

    setText(
      "dailyTargetProtein",
      fmt(proteinGoal)
    );

    /* ------------------------------------------
       CANTIDAD DE COMIDAS
    ------------------------------------------ */

    setText(
      "totalMeals",
      String(totals.meals)
    );

    /* ------------------------------------------
       BARRA DE PROGRESO TRADICIONAL
    ------------------------------------------ */

    const progressBar = $("dailyProgress");

    if (progressBar) {
      progressBar.style.width =
        `${caloriePercentage}%`;

      progressBar.setAttribute(
        "aria-valuenow",
        String(Math.round(caloriePercentage))
      );
    }

    /* ------------------------------------------
       INDICADOR CIRCULAR DE CALORÍAS
    ------------------------------------------ */

    const calorieRing = findProgressRing(
      "calories"
    );

    updateCircularProgress(
      calorieRing,
      totals.calories,
      calorieGoal
    );

    /* ------------------------------------------
       INDICADOR CIRCULAR DE PROTEÍNAS
    ------------------------------------------ */

    const proteinRing = findProgressRing(
      "protein"
    );

    updateCircularProgress(
      proteinRing,
      totals.protein,
      proteinGoal
    );

    /* ------------------------------------------
       PORCENTAJES
    ------------------------------------------ */

    setText(
      "calorieProgressPercentage",
      `${Math.round(caloriePercentage)}%`
    );

    setText(
      "proteinProgressPercentage",
      `${Math.round(proteinPercentage)}%`
    );

    /* ------------------------------------------
       VALORES CENTRALES DE LOS ANILLOS
    ------------------------------------------ */

    setText(
      "calorieRingValue",
      fmt(totals.calories)
    );

    setText(
      "proteinRingValue",
      fmt(totals.protein)
    );

    /* ------------------------------------------
       METAS DE LOS ANILLOS
    ------------------------------------------ */

    setText(
      "calorieRingGoal",
      `de ${fmt(calorieGoal)} kcal`
    );

    setText(
      "proteinRingGoal",
      `de ${fmt(proteinGoal)} g`
    );

    updateTodayLabel();
  }

  /* ============================================
     CALORIETRACK - PARTE 8
     CONTROL DE HIDRATACIÓN
  ============================================ */

  const WATER_GOAL = 2000;

  /* ============================================
     CONVERTIR CANTIDADES A MILILITROS
  ============================================ */

  function waterToMl(amount, unit) {
    const value = num(amount);

    if (!positive(value)) {
      return 0;
    }

    switch (unit) {
      case "glass":
        return value * 250;

      case "l":
        return value * 1000;

      case "ml":
        return value;

      default:
        return 0;
    }
  }

  /* ============================================
     OBTENER AGUA CONSUMIDA HOY
  ============================================ */

  function getTodayWaterEntries() {
    const currentDate = today();

    return waterEntries.filter(
      entry => entry.date === currentDate
    );
  }

  function getDailyWaterTotal() {
    return getTodayWaterEntries().reduce(
      (total, entry) => {
        const amount = num(entry.ml);

        return total + (
          Number.isFinite(amount) && amount > 0
            ? amount
            : 0
        );
      },
      0
    );
  }

  /* ============================================
     FORMATEAR CANTIDAD DE AGUA
  ============================================ */

  function formatWater(ml) {
    if (ml >= 1000) {
      return `${fmt(ml / 1000)} L`;
    }

    return `${fmt(ml)} ml`;
  }

  /* ============================================
     CREAR PANEL DE HIDRATACIÓN
  ============================================ */

  function createWaterTracker() {
    const mount = $("waterTrackerMount");

    if (!mount) {
      renderWater();
      return;
    }

    mount.innerHTML = `
      <section class="water-card water-modern" aria-label="Seguimiento de hidratación">
        <div class="water-modern-top">
          <div><p class="eyebrow">HIDRATACIÓN DIARIA</p><h2>Tu consumo de agua</h2><p class="water-modern-caption">Cada vaso cuenta para tu bienestar.</p></div>
          <div class="water-modern-icon" aria-hidden="true">💧</div>
        </div>
        <div class="water-modern-stats">
          <div class="water-modern-stat"><strong id="waterTotal">0 ml</strong><span>Consumidos hoy</span></div>
          <div class="water-modern-stat"><strong id="waterRemaining">2.000 ml</strong><span>Para tu referencia</span></div>
        </div>
        <div class="water-modern-progress-head"><span>Progreso diario</span><strong id="waterProgressText">0%</strong></div>
        <div class="water-progress" role="progressbar" aria-label="Progreso de agua"><div id="waterProgress" class="water-progress-fill"></div></div>
        <p class="water-modern-equivalent" id="waterEquivalent">0 vasos de 250 ml</p>
        <div class="water-modern-quick-title">Agregar rápidamente</div>
        <div class="water-modern-quick">
          <button type="button" class="water-quick-btn" data-water-ml="150"><span>💧</span><strong>+150 ml</strong></button>
          <button type="button" class="water-quick-btn" data-water-ml="250"><span>🥛</span><strong>+250 ml</strong></button>
          <button type="button" class="water-quick-btn" data-water-ml="500"><span>💦</span><strong>+500 ml</strong></button>
        </div>
        <form id="waterForm" class="water-form water-modern-form">
          <div class="water-form-group"><label for="waterAmount">Otra cantidad</label><input id="waterAmount" type="number" min="0.01" step="any" value="1" required></div>
          <div class="water-form-group"><label for="waterUnit">Unidad</label><select id="waterUnit"><option value="glass">Vasos (250 ml)</option><option value="l">Litros</option><option value="ml">Mililitros</option></select></div>
          <button type="submit" class="button water-add-button">+ Agregar agua</button>
        </form>
        <p id="waterError" class="form-error" role="alert"></p>
        <div class="water-history"><div class="water-modern-history-title"><h3>Registros de hoy</h3><span>Historial</span></div><div id="waterHistoryList" class="water-history-list"></div></div>
      </section>
    `;

    $("waterForm").addEventListener(
      "submit",
      addWater
    );

    $("waterUnit").addEventListener(
      "change",
      () => {
        const unit = $("waterUnit").value;

        $("waterAmount").value =
          unit === "ml"
            ? 250
            : unit === "l"
              ? 0.25
              : 1;
      }
    );

    mount.querySelectorAll("[data-water-ml]").forEach(button => {
      button.addEventListener("click", () => {
        $("waterUnit").value = "ml";
        $("waterAmount").value = button.dataset.waterMl;
        $("waterForm").requestSubmit();
      });
    });

    renderWater();
  }

  /* ============================================
     AGREGAR AGUA AL REGISTRO
  ============================================ */

  function addWater(event) {
    event.preventDefault();

    const amount = num(
      $("waterAmount")?.value
    );

    const unit = $("waterUnit")?.value;

    if (!positive(amount)) {
      setText(
        "waterError",
        "Ingresá una cantidad válida."
      );
      return;
    }

    const ml = waterToMl(amount, unit);

    if (!positive(ml) || ml > 10000) {
      setText(
        "waterError",
        "Ingresá una cantidad válida de hasta 10 litros."
      );
      return;
    }

    const entry = {
      id: uid(),
      date: today(),
      timestamp: new Date().toISOString(),
      amount,
      unit,
      ml
    };

    const previous = waterEntries.slice();

    waterEntries.push(entry);

    if (!write(KEYS.water, waterEntries, { add: entry })) {
      waterEntries = previous;
      return;
    }

    setText("waterError", "");

    renderWater();
  }

  /* ============================================
     ELIMINAR UN REGISTRO DE AGUA
  ============================================ */

  function deleteWaterEntry(id) {
    if (!window.confirm("¿Querés eliminar este registro de agua?")) return;
    const previous = waterEntries.slice();

    waterEntries = waterEntries.filter(
      entry => entry.id !== id
    );

    if (!write(KEYS.water, waterEntries, { remove: id })) {
      waterEntries = previous;
      return;
    }

    renderWater();
  }

  /* ============================================
     CREAR TARJETA DE REGISTRO DE AGUA
  ============================================ */

  function createWaterEntryCard(entry) {
    const item = node("div", "water-history-item");
    const icon = node("span", "water-entry-icon", "💧");
    icon.setAttribute("aria-hidden", "true");
    const details = node("div", "water-entry-details");
    const amountLabel = node("strong", "water-entry-amount", formatWater(num(entry.ml) || 0));
    let original = "";
    if (entry.unit === "glass") original = `${fmt(entry.amount)} vaso(s)`;
    else if (entry.unit === "l") original = `${fmt(entry.amount)} litro(s)`;
    else original = `${fmt(entry.amount)} ml`;
    details.append(amountLabel, node("span", "water-entry-description", `Cantidad ingresada: ${original}`));
    const removeButton = makeButton("×", "water-delete", () => deleteWaterEntry(entry.id));
    removeButton.setAttribute("aria-label", `Eliminar registro de ${formatWater(num(entry.ml) || 0)}`);
    removeButton.title = "Eliminar registro";
    item.append(icon, details, removeButton);
    return item;
  }

  /* ============================================
     ACTUALIZAR DASHBOARD DE AGUA
  ============================================ */

  function renderWater() {
    const entries = getTodayWaterEntries();

    const total = getDailyWaterTotal();

    const glasses = total / 250;

    const percentage = calculateProgress(
      total,
      WATER_GOAL
    );

    const realPercentage =
      (total / WATER_GOAL) * 100;

    /* ------------------------------------------
       RESUMEN DE HIDRATACIÓN
    ------------------------------------------ */

    setText(
      "waterTotal",
      formatWater(total)
    );

    setText(
      "waterEquivalent",
      `${fmt(glasses)} vasos de 250 ml`
    );

    setText("waterRemaining", formatWater(Math.max(0, WATER_GOAL - total)));

    /* ------------------------------------------
       INDICADOR CIRCULAR
    ------------------------------------------ */

    const ring = findProgressRing("water");

    updateCircularProgress(
      ring,
      total,
      WATER_GOAL
    );

    setText(
      "waterRingValue",
      formatWater(total)
    );

    setText(
      "waterRingGoal",
      "de 2 L"
    );

    setText(
      "waterProgressPercentage",
      `${Math.round(realPercentage)}%`
    );

    // Compatibilidad con identificadores
    // alternativos del dashboard.

    const waterCircle = $("waterCircle");

    if (waterCircle && waterCircle !== ring) {
      updateCircularProgress(
        waterCircle,
        total,
        WATER_GOAL
      );
    }

    setText(
      "waterCircleTotal",
      formatWater(total)
    );

    setText(
      "waterCirclePercent",
      `${Math.round(realPercentage)}%`
    );

    /* ------------------------------------------
       BARRA HORIZONTAL
    ------------------------------------------ */

    const progressBar = $("waterProgress");

    if (progressBar) {
      progressBar.style.width =
        `${percentage}%`;
    }

    setText(
      "waterProgressText",
      `${Math.round(realPercentage)}% de la referencia`
    );

    /* ------------------------------------------
       HISTORIAL DE AGUA
    ------------------------------------------ */

    const root = $("waterHistoryList");

    if (!root) return;

    root.replaceChildren();

    if (!entries.length) {
      root.append(
        node(
          "p",
          "helper-text",
          "Todavía no registraste agua hoy."
        )
      );

      return;
    }

    entries
      .slice()
      .reverse()
      .forEach(entry => {
        root.append(
          createWaterEntryCard(entry)
        );
      });
  }

  /* ============================================
     CALORIETRACK - PARTE 9
     PRODUCTOS PERSONALIZADOS
  ============================================ */

  /* ============================================
     CAMBIAR REFERENCIA NUTRICIONAL
  ============================================ */

  function updateReference() {
    const reference = $("newProductReference");
    const portionGroup = $("newProductPortionGroup");
    const portionInput = $("newProductPortionGrams");

    if (!reference || !portionGroup || !portionInput) {
      return;
    }

    const byPortion = reference.value === "portion";

    portionGroup.hidden = !byPortion;
    portionInput.required = byPortion;
  }

  /* ============================================
     ABRIR FORMULARIO DE PRODUCTO
  ============================================ */

  let productAIGeneration = 0;
  let productAIBusy = false;
  async function productAI(mode, file) {
    if (productAIBusy) return;
    const code = $("newProductBarcode").value.trim();
    if (!/^\d{8,14}$/.test(code)) { setText("productAIStatus", "Ingresá o escaneá el código de barras primero."); return; }
    const generation = ++productAIGeneration;
    productAIBusy = true;
    setText("productAIStatus", "Consultando IA…");
    try {
      const token = await window.calorieCatalogToken?.();
      if (!token) throw new Error("Iniciá sesión para usar IA.");
      const payload = {mode, barcode:code};
      if (mode === "photo") {
        const bitmap = await createImageBitmap(file);
        const canvas = document.createElement("canvas");
        const scale = Math.min(1, 1600 / Math.max(bitmap.width,bitmap.height));
        canvas.width = Math.max(1,Math.round(bitmap.width*scale)); canvas.height = Math.max(1,Math.round(bitmap.height*scale));
        canvas.getContext("2d").drawImage(bitmap,0,0,canvas.width,canvas.height); bitmap.close();
        payload.mime = "image/jpeg"; payload.image = canvas.toDataURL(payload.mime,0.82).split(",")[1];
        if (payload.image.length > 1333333) throw new Error("Foto demasiado grande. Probá otra foto.");
      }
      const response = await fetch(`${AI_API}/api/products/ai-draft`,{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${token}`},body:JSON.stringify(payload),signal:AbortSignal.timeout(29000)});
      const data = await response.json();
      if (!response.ok || !data.draft) throw new Error(data.error || "No se encontraron datos fiables.");
      if (generation !== productAIGeneration || $("newProductBarcode").value.trim() !== code || $("productModal").getAttribute("aria-hidden") === "true") return;
      const d = data.draft;
      if (!window.confirm("¿Completar el formulario con los datos sugeridos? Revisalos antes de guardar.")) {setText("productAIStatus","Datos no aplicados.");return;}
      for (const [id,key] of Object.entries({newProductName:"name",newProductBrand:"brand",newProductCalories:"kcal",newProductProtein:"protein",newProductCarbs:"carbs",newProductFats:"fats"})) {
        if (d[key] !== null && d[key] !== "" && d[key] !== undefined) $(id).value = d[key];
        else if (["kcal","protein","carbs","fats"].includes(key)) $(id).value = "";
      }
      $("newProductUnit").value = d.unit; $("newProductReference").value = "100"; updateReference();
      const sources = $("productAISources"); sources.replaceChildren();
      for (const url of d.sources || []) { if (!url.startsWith("https://")) continue; const a = document.createElement("a"); a.href=url; a.target="_blank"; a.rel="noopener noreferrer"; a.textContent="Consultar fuente de IA"; sources.append(a,document.createElement("br")); }
      setText("productAIStatus","Borrador de IA: verificá los valores con el envase. No se guardó todavía.");
    } catch(error) { if(generation===productAIGeneration) setText("productAIStatus",error.message || "No se pudo consultar IA. Completá manualmente."); }
    finally { productAIBusy=false; }
  }

  function openProductForm(
    barcode = "",
    product = null
  ) {
    const form = $("productForm");

    if (!form) {
      console.error(
        "No se encontró el formulario productForm."
      );
      return;
    }

    productAIGeneration++;
    setText("productAIStatus", "");
    $("productAISources")?.replaceChildren();
    form.reset();
    if ($("newProductShare")) $("newProductShare").checked = Boolean(barcode);

    const barcodeInput = $("newProductBarcode");
    const nameInput = $("newProductName");
    const brandInput = $("newProductBrand");
    const unitInput = $("newProductUnit");

    if (barcodeInput) {
      barcodeInput.value = barcode || "";
    }

    if (nameInput) {
      nameInput.value = product?.name || "";
    }

    if (brandInput) {
      brandInput.value = product?.brand || "";
    }

    if (unitInput) {
      unitInput.value = product?.unit || "g";
    }

    if (product && nonnegative(product.kcal)) {
      const caloriesInput = $("newProductCalories");

      if (caloriesInput) {
        caloriesInput.value = product.kcal;
      }
    }

    if (product && nonnegative(product.protein)) {
      const proteinInput = $("newProductProtein");

      if (proteinInput) {
        proteinInput.value = product.protein;
      }
    }

    pendingImage = safeImage(product?.image);
    if ($("newProductCarbs")) $("newProductCarbs").value = nonnegative(product?.carbs) ? product.carbs : "";
    if ($("newProductFats")) $("newProductFats").value = nonnegative(product?.fats) ? product.fats : "";

    updateReference();

    setText("productError", "");

    openModal("productModal");
  }

  /* ============================================
     GUARDAR PRODUCTO PERSONALIZADO
  ============================================ */

  async function saveManualProduct(event) {
    event.preventDefault();

    const name = String(
      $("newProductName")?.value || ""
    ).trim();

    const brand = String(
      $("newProductBrand")?.value || ""
    ).trim();

    const barcode = String(
      $("newProductBarcode")?.value || ""
    ).trim();

    const calories = num(
      $("newProductCalories")?.value
    );

    const protein = num($("newProductProtein")?.value);
    const carbsRaw = $("newProductCarbs")?.value?.trim() || "";
    const fatsRaw = $("newProductFats")?.value?.trim() || "";
    const carbs = carbsRaw === "" ? null : num(carbsRaw);
    const fats = fatsRaw === "" ? null : num(fatsRaw);
    if ((carbs !== null && !nonnegative(carbs)) || (fats !== null && !nonnegative(fats))) {
      setText("productError", "Los carbohidratos y grasas deben ser números positivos o quedar vacíos."); return;
    }

    const byPortion =
      $("newProductReference")?.value === "portion";

    const portion = byPortion
      ? num($("newProductPortionGrams")?.value)
      : 100;

    /* ------------------------------------------
       VALIDAR INFORMACIÓN
    ------------------------------------------ */

    if (!name) {
      setText(
        "productError",
        "Ingresá el nombre del alimento."
      );
      return;
    }

    if (
      !nonnegative(calories) ||
      !nonnegative(protein)
    ) {
      setText(
        "productError",
        "Las calorías y proteínas deben ser números válidos."
      );
      return;
    }

    if (!positive(portion)) {
      setText(
        "productError",
        "Ingresá una porción mayor a cero."
      );
      return;
    }

    if (
      barcode &&
      !/^\d{8,14}$/.test(barcode)
    ) {
      setText(
        "productError",
        "El código de barras debe tener entre 8 y 14 dígitos."
      );
      return;
    }

    /* ------------------------------------------
       CONVERTIR VALORES A CADA 100 g O ml
    ------------------------------------------ */

    const caloriesPer100 =
      (calories * 100) / portion;

    const proteinPer100 =
      (protein * 100) / portion;

    const unit = $("newProductUnit")?.value === "ml"
      ? "ml"
      : "g";

    const product = {
      id: uid(),

      name,
      brand,
      barcode,

      kcal: caloriesPer100,
      protein: proteinPer100,
      carbs: carbs === null ? null : carbs * 100 / portion,
      fats: fats === null ? null : fats * 100 / portion,

      unit,

      portion,

      source: "manual",

      image: pendingImage,

      quantity: "",
      servingSize: "",

      unitWeight: byPortion
        ? portion
        : null
    };

    /* ------------------------------------------
       GUARDAR EN CATÁLOGO
    ------------------------------------------ */

    if ($("newProductShare")?.checked && !barcode) { setText("productError", "Ingresá el código de barras para compartir."); return; }
    if (barcode && $("newProductShare")?.checked) {
      if (!brand) { setText("productError", "Ingresá la marca para compartir el producto."); return; }
      const submit = $("productForm").querySelector('[type="submit"]');
      if (submit.disabled) return;
      submit.disabled = true;
      try {
        const token = await window.calorieCatalogToken?.();
        if (!token) throw new Error("Iniciá sesión para compartir el producto. Podés desmarcar la opción para guardarlo solo en este dispositivo.");
        const response = await fetch(`${AI_API}/api/products/contribute`, {method:"POST", headers:{"Content-Type":"application/json",Authorization:`Bearer ${token}`}, body:JSON.stringify({name,brand,barcode,kcal:product.kcal,protein:product.protein,carbs:product.carbs,fats:product.fats,unit}),signal:AbortSignal.timeout(15000)});
        const data = await response.json();
        if (!response.ok || !data.product) throw new Error(data.error || "No se confirmó el guardado compartido.");
        const saved = fromOFF(data.product);
        if (!saved || !validNutrition(saved)) throw new Error("Respuesta nutricional inválida.");
        Object.assign(product,saved);
        rememberOFF([saved]);
        productSearchCache.clear();
      } catch(error) { setText("productError",error.message || "No se pudo guardar en Supabase."); return; }
      finally { submit.disabled = false; }
    }
    if (!storeProduct(product)) {
      setText(
        "productError",
        "No se pudo guardar el producto."
      );
      return;
    }

    closeModal("productModal");

    /* ------------------------------------------
       SELECCIONAR PRODUCTO SI ESTAMOS
       REGISTRANDO UNA COMIDA
    ------------------------------------------ */

    const mealModal = $("mealModal");

    if (
      mealModal &&
      mealModal.classList.contains("is-open")
    ) {
      selectProduct(product);
    }

    pendingImage = "";
  }

  /* ============================================
     CALORIETRACK - PARTE 10
     ESCÁNER DE CÓDIGOS DE BARRAS
  ============================================ */

  /* ============================================
     INICIAR ESCÁNER
  ============================================ */

  async function startScanner() {
    const section = $("scannerSection");
    const button = $("scanButton");
    if (!window.Html5Qrcode || !window.Html5QrcodeSupportedFormats) {
      setText("scannerStatus", "No se pudo cargar el lector de códigos de barras.");
      if (section) section.hidden = false;
      return;
    }
    if (scannerStarting || scanner?.isScanning) return;
    scannerStarting = true;
    if (section) { section.hidden = false; section.scrollIntoView({block:"nearest"}); }
    setText("scannerStatus", "Iniciando cámara trasera...");
    const startedAt = performance.now();
    try {
      if (!scanner) {
        const F = window.Html5QrcodeSupportedFormats;
        scanner = new Html5Qrcode("reader", {
          formatsToSupport: [F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E],
          verbose: false
        });
      }
      const config = {
        fps: 15,
        qrbox: (viewWidth, viewHeight) => ({
          width: Math.max(120, Math.min(320, Math.floor(viewWidth * 0.88))),
          height: Math.max(75, Math.min(160, Math.floor(viewHeight * 0.55)))
        }),
        aspectRatio: 1.777778,
        disableFlip: true
      };
      // Evita enumerar cámaras antes de abrir la trasera.
      // En dispositivos sin cámara 'environment' usamos selección manual automática.
      try {
        await scanner.start({ facingMode: "environment" }, config, onBarcodeScanned);
      } catch (firstError) {
        const cameras = await Html5Qrcode.getCameras();
        if (!cameras.length) throw firstError;
        const camera = cameras.find(c => /back|rear|trasera|environment/i.test(c.label)) || cameras[0];
        await scanner.start(camera.id, config, onBarcodeScanned);
      }
      if (button) button.disabled = true;
      setText("scannerStatus", "Cámara lista. Centrá el código de barras y acercalo hasta que se vea nítido.");
      console.info(`[CalorieTrack] Cámara iniciada en ${Math.round(performance.now() - startedAt)} ms`);
    } catch (error) {
      console.error("Error al iniciar el escáner:", error);
      setText("scannerStatus", error?.message || "No se pudo iniciar la cámara. Revisá los permisos.");
    } finally {
      scannerStarting = false;
    }
  }

  /* ============================================
     DETENER ESCÁNER
  ============================================ */

  async function stopScanner({ keepStatus = false } = {}) {
    const button = $("scanButton");

    if (button) {
      button.disabled = false;
    }

    if (scanner?.isScanning) {
      try {
        await scanner.stop();

      } catch (error) {
        console.warn(
          "No se pudo detener la cámara:",
          error
        );
      }
    }

    const section = $("scannerSection");

    if (section) {
      section.hidden = !keepStatus;
    }
  }

  /* ============================================
     PROCESAR CÓDIGO DE BARRAS
  ============================================ */

  async function onBarcodeScanned(code) {
    if (scanBusy) return;

    const barcode = String(code || "").trim();
    if (!/^\d{8,14}$/.test(barcode)) {
      setText("scannerStatus", "El código detectado no es un EAN/UPC válido. Intentá nuevamente.");
      return;
    }

    scanBusy = true;

    try {
      const scannedAt = performance.now();
      setText("scannerStatus", `Código detectado: ${String(code).trim()}. Buscando producto...`);
      await stopScanner({ keepStatus: true });
      setText("scannerStatus", `Código ${barcode} detectado. Consultando el producto...`);

      const box = $("scannedProduct");

      if (!box) {
        return;
      }

      box.hidden = false;

      box.replaceChildren(
        node(
          "p",
          "",
          "Buscando en nuestro catálogo y fuentes externas..."
        )
      );

      // Buscar primero en productos guardados
      // y después en la base de datos online.

      const product = await lookupBarcode(barcode);
      console.info(`[CalorieTrack] Consulta de producto: ${Math.round(performance.now() - scannedAt)} ms`);

      box.replaceChildren();

      /* ------------------------------------------
         PRODUCTO NO ENCONTRADO
      ------------------------------------------ */

      if (!product) {
        setText("scannerStatus", `No encontramos el código ${barcode}. Podés crear el producto o volver a escanear.`);
        box.append(
          node(
            "p",
            "",
            "No encontramos este producto. Podés cargarlo manualmente."
          ),

          makeButton(
            "Buscar con IA o registrar",
            "button button-primary",
            () => {openProductForm(barcode); productAI("web");}
          ),
          makeButton("Volver a escanear", "button button-soft", startScanner)
        );

        return;
      }

      /* ------------------------------------------
         PRODUCTO ENCONTRADO
      ------------------------------------------ */

      setText("scannerStatus", `Producto encontrado para el código ${barcode}.`);
      const productName = node(
        "h3",
        "",
        productLabel(product)
      );

      box.append(productName);
      const porcion=detalleMedida(product);
      if(porcion)box.append(node("p","ct-porcion",porcion));

      if (product.image) {
        box.append(
          productImage(product)
        );
      }

      if (validNutrition(product)) {
        box.append(
          node(
            "p",
            "",
            `${fmt(product.kcal)} kcal · ` +
            `${fmt(product.protein)} g proteínas ` +
            `por 100 ${product.unit}`
          ),

          makeButton(
            "Seleccionar producto",
            "button button-primary",
            () => selectProduct(product)
          )
        );

      } else {
        box.append(
          node(
            "p",
            "",
            "Encontramos el producto, pero faltan datos nutricionales."
          ),

          makeButton(
            "Completar información",
            "button button-primary",
            () => openProductForm(
              code,
              product
            )
          )
        );
      }

    } catch (error) {
      console.error(
        "Error al consultar el producto:",
        error
      );

      setText(
        "scannerStatus",
        "No se pudo consultar el producto. Revisá tu conexión e intentá nuevamente."
      );
      const box = $("scannedProduct");
      if (box) {
        box.hidden = false;
        box.replaceChildren(
          node("p", "", "La consulta falló. Podés registrar el producto con su etiqueta nutricional."),
          makeButton("Buscar con IA o registrar", "button button-primary", () => {openProductForm(barcode); productAI("web");}),
          makeButton("Volver a escanear", "button button-primary", startScanner)
        );
      }

    } finally {
      scanBusy = false;
    }
  }

  /* ============================================
     CALORIETRACK - PARTE 11
     OBJETIVOS NUTRICIONALES
  ============================================ */

  /* ============================================
     MOSTRAR OBJETIVOS GUARDADOS
  ============================================ */

  function renderGoals() {
    const calories = getCalorieGoal();
    const protein = getProteinGoal();

    const calorieInput = $("goalCalories");
    const proteinInput = $("goalProtein");
    const carbInput = $("goalCarbs");
    const fatInput = $("goalFats");
    if (carbInput) carbInput.value = positive(goal.carbs) ? goal.carbs : "";
    if (fatInput) fatInput.value = positive(goal.fats) ? goal.fats : "";

    if (calorieInput) {
      calorieInput.value = calories;
    }

    if (proteinInput) {
      proteinInput.value = protein;
    }

    setText(
      "currentCalorieGoal",
      `${fmt(calories)} kcal`
    );

    setText(
      "currentProteinGoal",
      `${fmt(protein)} g`
    );

    setText(
      "goalCaloriesLabel",
      `${fmt(calories)} kcal`
    );

    setText(
      "goalProteinLabel",
      `${fmt(protein)} g`
    );
  }

  /* ============================================
     GUARDAR OBJETIVOS
  ============================================ */

  function saveGoals(event) {
    if (event) {
      event.preventDefault();
    }

    const calories = num(
      $("goalCalories")?.value
    );

    const protein = num($("goalProtein")?.value);
    const carbsRaw = $("goalCarbs")?.value.trim() || "";
    const fatsRaw = $("goalFats")?.value.trim() || "";
    const carbs = carbsRaw === "" ? null : Number(carbsRaw);
    const fats = fatsRaw === "" ? null : Number(fatsRaw);
    if ((carbs !== null && (!positive(carbs) || carbs > 1500)) ||
        (fats !== null && (!positive(fats) || fats > 500))) {
      setText("goalError", "Revisá los carbohidratos y grasas ingresados, o dejalos vacíos.");
      return;
    }

    /* ------------------------------------------
       VALIDACIONES
    ------------------------------------------ */

    if (
      !positive(calories) ||
      !positive(protein)
    ) {
      setText(
        "goalError",
        "Ingresá objetivos mayores a cero."
      );
      return;
    }

    if (
      calories < 500 ||
      calories > 10000
    ) {
      setText(
        "goalError",
        "Ingresá un objetivo calórico válido."
      );
      return;
    }

    if (
      protein < 1 ||
      protein > 500
    ) {
      setText(
        "goalError",
        "Ingresá un objetivo de proteínas válido."
      );
      return;
    }

    /* ------------------------------------------
       GUARDAR EN ALMACENAMIENTO LOCAL
    ------------------------------------------ */

    const previous = { ...goal };

    goal = {
      ...goal,
      calories,
      protein,
      carbs,
      fats,
    };

    if (!write(KEYS.goal, goal)) {
      goal = previous;

      setText(
        "goalError",
        "No se pudieron guardar los objetivos."
      );

      return;
    }

    /* ------------------------------------------
       ACTUALIZAR INTERFAZ
    ------------------------------------------ */

    setText("goalError", "");

    renderGoals();
    renderDashboard();

    setText(
      "goalSuccess",
      "¡Tus objetivos se guardaron correctamente!"
    );
  }

  /* ============================================
     RESTABLECER OBJETIVOS
  ============================================ */

  function resetGoals() {
    const confirmed = confirm(
      "¿Querés restablecer los objetivos predeterminados?"
    );

    if (!confirmed) return;

    const previous = { ...goal };

    goal = {
      ...goal,
      calories: 2000,
      protein: 120
    };

    if (!write(KEYS.goal, goal)) {
      goal = previous;
      return;
    }

    setText("goalError", "");

    setText(
      "goalSuccess",
      "Objetivos restablecidos correctamente."
    );

    renderGoals();
    renderDashboard();
  }

  /* ============================================
     MOSTRAR CALORÍAS RESTANTES
  ============================================ */

  function updateRemainingCalories() {
    const totals = getDailyTotals();

    const target = getCalorieGoal();

    const remaining = Math.max(
      0,
      target - totals.calories
    );

    const exceeded = Math.max(
      0,
      totals.calories - target
    );

    setText(
      "remainingCalories",
      `${fmt(remaining)} kcal`
    );

    setText(
      "remainingProtein",
      `${fmt(
        Math.max(
          0,
          getProteinGoal() - totals.protein
        )
      )} g`
    );

    const status = $("calorieGoalStatus");

    if (status) {
      if (exceeded > 0) {
        status.textContent =
          `Superaste tu objetivo por ${fmt(exceeded)} kcal.`;

        status.dataset.status = "exceeded";

      } else if (remaining === 0) {
        status.textContent =
          "Alcanzaste tu objetivo diario.";

        status.dataset.status = "completed";

      } else {
        status.textContent =
          `Te quedan ${fmt(remaining)} kcal para tu objetivo.`;

        status.dataset.status = "remaining";
      }
    }
  }

  /* ============================================
     RESUMEN GENERAL DE OBJETIVOS
  ============================================ */

  function updateGoalSummary() {
    const totals = getDailyTotals();

    const calorieGoal = getCalorieGoal();
    const proteinGoal = getProteinGoal();

    const caloriePercent =
      calorieGoal > 0
        ? (totals.calories / calorieGoal) * 100
        : 0;

    const proteinPercent =
      proteinGoal > 0
        ? (totals.protein / proteinGoal) * 100
        : 0;

    setText(
      "goalCaloriePercentage",
      `${Math.round(caloriePercent)}%`
    );

    setText(
      "goalProteinPercentage",
      `${Math.round(proteinPercent)}%`
    );

    updateRemainingCalories();
  }

  /* ============================================
     CALORIETRACK - PARTE 12
     INICIALIZACIÓN Y EVENTOS
  ============================================ */

  /* ============================================
     COMPATIBILIDAD CON LOS ANILLOS DEL HTML
  ============================================ */

  function refreshCircularDashboard() {
    const totals = getDailyTotals();

    const caloriesGoal = getCalorieGoal();
    const proteinGoal = getProteinGoal();

    const waterTotal = getDailyWaterTotal();

    const indicators = [
      {
        id: "calorieCircle",
        value: totals.calories,
        target: caloriesGoal,
        percentId: "caloriePercent"
      },
      {
        id: "proteinCircle",
        value: totals.protein,
        target: proteinGoal,
        percentId: "proteinPercent"
      },
      {
        id: "waterCircle",
        value: waterTotal,
        target: WATER_GOAL,
        percentId: "waterCirclePercent"
      }
    ];

    indicators.forEach(item => {
      const ring = $(item.id);

      const percentage = calculateProgress(
        item.value,
        item.target
      );

      if (ring) {
        ring.style.setProperty(
          "--progress",
          `${percentage}%`
        );

        ring.setAttribute(
          "role",
          "progressbar"
        );

        ring.setAttribute(
          "aria-valuemin",
          "0"
        );

        ring.setAttribute(
          "aria-valuemax",
          "100"
        );

        ring.setAttribute(
          "aria-valuenow",
          String(Math.round(percentage))
        );
      }

      setText(
        item.percentId,
        `${Math.round(percentage)}%`
      );
    });

    setText(
      "proteinGoalLabel",
      `Meta: ${fmt(proteinGoal)} g`
    );

    setText(
      "dailyRemainingCalories",
      `Te quedan ${fmt(
        Math.max(
          0,
          caloriesGoal - totals.calories
        )
      )} kcal.`
    );

    setText(
      "totalProtein",
      fmt(totals.protein)
    );

    setText(
      "waterCircleTotal",
      formatWater(waterTotal)
    );
  }

  /* ============================================
     ACTUALIZACIÓN GENERAL
  ============================================ */

  function refreshAll() {
    renderDashboard();
    renderMeals();
    renderWater();
    renderSavedProducts();
    updateGoalSummary();
    refreshCircularDashboard();
  }

  /* ============================================
     CONFIGURAR OBJETIVOS DESDE EL FORMULARIO
  ============================================ */

  function saveGoal(event) {
    event.preventDefault();

    const weight = num(
      $("goalWeight")?.value
    );

    const height = num(
      $("goalHeight")?.value
    );

    const age = num(
      $("goalAge")?.value
    );

    const sex = $("goalSex")?.value;

    const activity = $("goalActivity")?.value;

    const goalType = $("goalType")?.value;

    if (
      !positive(weight) ||
      !positive(height) ||
      !positive(age)
    ) {
      setText(
        "goalError",
        "Completá correctamente peso, altura y edad."
      );
      return;
    }

    if (
      weight < 20 ||
      weight > 400 ||
      height < 100 ||
      height > 250 ||
      age < 15 ||
      age > 110
    ) {
      setText(
        "goalError",
        "Revisá los valores ingresados."
      );
      return;
    }

    // Estimación de metabolismo basal
    // mediante Mifflin-St Jeor.

    const base =
      10 * weight +
      6.25 * height -
      5 * age;

    const bmr = base + (
      sex === "female" ? -161 : 5
    );

    const activityFactors = {
      sedentary: 1.2,
      light: 1.375,
      moderate: 1.55,
      active: 1.725,
      very_active: 1.9
    };

    const numericActivity = Number(activity);
    const factor = Number.isFinite(numericActivity) && numericActivity >= 1.2 && numericActivity <= 1.9
      ? numericActivity
      : (activityFactors[activity] || 1.2);

    let calories = bmr * factor;

    if (
      goalType === "lose" ||
      goalType === "weight_loss" ||
      goalType === "deficit"
    ) {
      calories -= 300;
    }

    if (
      goalType === "gain" ||
      goalType === "muscle_gain" ||
      goalType === "surplus"
    ) {
      calories += 250;
    }

    calories = Math.round(calories);

    const protein = Math.round(weight * 1.6);
    const carbsRaw = $("goalCarbs")?.value.trim() || "";
    const fatsRaw = $("goalFats")?.value.trim() || "";
    const carbs = carbsRaw === "" ? null : Number(carbsRaw);
    const fats = fatsRaw === "" ? null : Number(fatsRaw);
    if ((carbs !== null && (!positive(carbs) || carbs > 1500)) ||
        (fats !== null && (!positive(fats) || fats > 500))) {
      setText("goalError", "Ingresá metas válidas o dejá esos campos vacíos.");
      return;
    }

    const previous = { ...goal };

    goal = {
      ...goal,
      calories,
      protein,
      carbs,
      fats,
      weight,
      height,
      age,
      sex,
      activity,
      goalType
    };

    if (!write(KEYS.goal, goal)) {
      goal = previous;
      return;
    }

    setText("goalError", "");
    const goalResultElement = $("goalResult");
    if (goalResultElement) goalResultElement.hidden = false;

    setText(
      "goalResult",
      `Objetivo estimado: ${fmt(calories)} kcal ` +
      `y ${fmt(protein)} g de proteínas por día.`
    );

    refreshAll();
  }

  /* ============================================
     CONECTAR BOTONES DE FORMA SEGURA
  ============================================ */

  function bindClick(id, callback) {
    const element = $(id);

    if (!element) return;

    element.addEventListener(
      "click",
      callback
    );
  }

  function bindSubmit(id, callback) {
    const element = $(id);

    if (!element) return;

    element.addEventListener(
      "submit",
      callback
    );
  }

  /* ============================================
     DICTADO DE COMIDAS POR VOZ
     API Web Speech (según navegador)
  ============================================ */

  let voiceRecognition = null;
  let voiceListening = false;

  function stopVoiceRecognition() {
    if (voiceRecognition && voiceListening) voiceRecognition.stop();
  }

  function initializeVoiceInput() {
    const button = $("voiceMealButton");
    const status = $("voiceMealStatus");
    const input = $("mealDescription");
    if (!button || !status || !input) return;

    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) {
      button.disabled = true;
      status.textContent = "El dictado no está disponible en este navegador. Probá Chrome o Edge actualizado.";
      return;
    }

    const recognition = new Recognition();
    voiceRecognition = recognition;
    recognition.lang = "es-AR";
    // Una frase por pulsación. Los resultados provisionales se descartan
    // para evitar repeticiones en Chrome para Android.
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    let originalText = "";
    let capturedText = "";
    let receivedFinal = false;

    function normalizeVoiceText(text) {
      return String(text || "").toLocaleLowerCase("es-AR")
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
    }

    recognition.onstart = () => {
      voiceListening = true;
      button.classList.add("is-listening");
      button.setAttribute("aria-pressed", "true");
      button.textContent = "■ Detener dictado";
      status.textContent = "Escuchando una frase...";
    };

    recognition.onresult = event => {
      if (receivedFinal) return;
      const fragments = [];
      for (let i = 0; i < event.results.length; i++) {
        if (!event.results[i].isFinal) continue;
        const phrase = (event.results[i][0]?.transcript || "").trim();
        if (!phrase) continue;
        // Algunas implementaciones devuelven varias veces el mismo resultado.
        if (fragments.some(part => normalizeVoiceText(part) === normalizeVoiceText(phrase))) continue;
        fragments.push(phrase);
      }
      if (!fragments.length) return;
      const transcript = fragments.join(" ").trim();
      if (!transcript) return;
      receivedFinal = true;
      capturedText = transcript;
      const before = normalizeVoiceText(originalText);
      const spoken = normalizeVoiceText(transcript);
      input.value = before && (before === spoken || before.endsWith(" " + spoken))
        ? originalText
        : [originalText, transcript].filter(Boolean).join(" ").trim();
      input.dispatchEvent(new Event("input", { bubbles: true }));
      status.textContent = "Frase reconocida. Revisá el texto antes de agregar la comida.";
    };

    recognition.onerror = event => {
      const messages = {
        "not-allowed": "Permití el acceso al micrófono en el navegador.",
        "audio-capture": "No se detectó un micrófono disponible.",
        "no-speech": "No se detectó voz. Intentá nuevamente.",
        "network": "Error de conexión del reconocimiento de voz.",
        "service-not-allowed": "El servicio de voz no está permitido."
      };
      status.textContent = messages[event.error] || "No se pudo reconocer la voz.";
    };

    recognition.onend = () => {
      voiceListening = false;
      button.classList.remove("is-listening");
      button.setAttribute("aria-pressed", "false");
      button.textContent = "Dictar comida";
      if (receivedFinal && capturedText) {
        analyzeFullMealPhrase();
      } else if (status.textContent.startsWith("Escuchando")) {
        status.textContent = "No se reconoció ninguna frase. Intentá nuevamente.";
      }
    };

    button.addEventListener("click", () => {
      if (voiceListening) {
        recognition.stop();
        return;
      }
      originalText = input.value.trim();
      capturedText = "";
      receivedFinal = false;
      try {
        recognition.start();
      } catch (error) {
        console.error("No se pudo iniciar el dictado:", error);
        status.textContent = "No se pudo iniciar el micrófono. Intentá nuevamente.";
      }
    });
  }

  /* ============================================
     INICIALIZAR CALORIETRACK
  ============================================ */


  /* ============================================
     INTERPRETACIÓN LOCAL DE FRASES
     Valores aproximados por 100 g / ml.
     No sustituye etiquetas nutricionales.
  ============================================ */
  const PHRASE_FOODS = [
    ["cafe con leche", "Café con leche", 45, 3.1, 200, "ml"],
    ["café con leche", "Café con leche", 45, 3.1, 200, "ml"],
    ["mate cocido con leche", "Mate cocido con leche", 40, 2.8, 200, "ml"],
    ["queso crema", "Queso crema", 230, 5.5, 20, "g"],
    ["queso untable", "Queso untable", 230, 5.5, 20, "g"],
    ["pan lactal", "Pan lactal", 260, 9, 30, "g"],
    ["pan integral", "Pan integral", 250, 10, 35, "g"],
    ["leche descremada", "Leche descremada", 35, 3.4, 200, "ml"],
    ["leche entera", "Leche entera", 61, 3.2, 200, "ml"],
    ["carne picada", "Carne picada cocida", 250, 26, 100, "g"],
    ["pechuga de pollo", "Pechuga de pollo cocida", 165, 31, 150, "g"],
    ["pollo", "Pollo cocido", 165, 31, 150, "g"],
    ["arroz integral", "Arroz integral cocido", 111, 2.6, 150, "g"],
    ["arroz", "Arroz cocido", 130, 2.7, 150, "g"],
    ["fideos", "Fideos cocidos", 158, 5.8, 150, "g"],
    ["pasta", "Pasta cocida", 158, 5.8, 150, "g"],
    ["rapiditas integrales", "Tortilla integral", 290, 9, 40, "g"],
    ["rapiditas", "Tortilla de trigo", 310, 8, 40, "g"],
    ["tostadas", "Tostada de pan", 265, 9, 30, "g"],
    ["tostada", "Tostada de pan", 265, 9, 30, "g"],
    ["huevos", "Huevo", 143, 12.6, 50, "g"],
    ["huevo", "Huevo", 143, 12.6, 50, "g"],
    ["banana", "Banana", 89, 1.1, 120, "g"],
    ["manzana", "Manzana", 52, 0.3, 180, "g"],
    ["naranja", "Naranja", 47, 0.9, 140, "g"],
    ["yogur", "Yogur natural", 63, 3.5, 190, "g"],
    ["yogurt", "Yogur natural", 63, 3.5, 190, "g"],
    ["avena", "Avena seca", 389, 16.9, 40, "g"],
    ["atun", "Atún al natural", 116, 26, 120, "g"],
    ["atún", "Atún al natural", 116, 26, 120, "g"],
    ["lentejas", "Lentejas cocidas", 116, 9, 150, "g"],
    ["papa", "Papa cocida", 87, 1.9, 150, "g"],
    ["batata", "Batata cocida", 86, 1.6, 150, "g"],
    ["tomate", "Tomate", 18, 0.9, 100, "g"],
    ["lechuga", "Lechuga", 15, 1.4, 50, "g"],
    ["cebolla", "Cebolla", 40, 1.1, 80, "g"],
    ["zanahoria", "Zanahoria", 41, 0.9, 80, "g"],
    ["morron", "Morrón", 31, 1, 100, "g"],
    ["morrón", "Morrón", 31, 1, 100, "g"],
    ["palta", "Palta", 160, 2, 100, "g"],
    ["queso", "Queso semiduro", 350, 25, 30, "g"],
    ["aceite", "Aceite", 884, 0, 10, "g"],
    ["azucar", "Azúcar", 387, 0, 5, "g"],
    ["azúcar", "Azúcar", 387, 0, 5, "g"],
    ["manteca", "Manteca", 717, 0.9, 10, "g"],
    ["cafe", "Café negro", 1, 0.1, 200, "ml"],
    ["café", "Café negro", 1, 0.1, 200, "ml"],
    ["leche", "Leche", 61, 3.2, 200, "ml"],
    ["mate cocido", "Mate cocido", 1, 0, 200, "ml"],
    ["agua", "Agua", 0, 0, 250, "ml"]
  ].map(([alias, name, kcal, protein, serving, unit]) => ({
    alias: normalize(alias), name, kcal, protein, serving, unit
  })).sort((a,b) => b.alias.length - a.alias.length);

  const NUMBER_WORDS = {
    un:1, una:1, uno:1, dos:2, tres:3, cuatro:4, cinco:5,
    seis:6, siete:7, ocho:8, nueve:9, diez:10, media:0.5, medio:0.5
  };
  let phraseDraft = [];
  let analysisRevision = 0;

  function interpretMealPhrase(text) {
    // Separar la lista antes de normalizar: una coma entre dígitos es decimal.
    const cleaned = String(text).toLowerCase().normalize("NFD")
      .replace(/[()]/g, " ")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/(\d),(?=\d)/g, "$1.")
      .replace(/\b(cafe con leche|mate cocido con leche)\b/g, m => m.replaceAll(" ", "_"))
      .replace(/\b(?:hoy|me|comi|comer|comimos|tome|tomo|desayune|merende|cene|almorce|prepare)\b/g, " ");
    const parts = cleaned.split(/\b(?:y|con|mas|ademas|junto a)\b|[,;+\n]+/);
    const recognized = [], unknown = [];
    for (const segment of parts) {
      const part = segment.replaceAll("_", " ").trim().replace(/[.!?]+$/, "").replace(/\s+/g, " ").trim();
      if (!part) continue;
      let quantity = part;
      const match = PHRASE_FOODS.find(food => {
        const alias = new RegExp(`(?:^|\\s)${food.alias}s?(?=\\s|$)`);
        if (!alias.test(part)) return false;
        quantity = part.replace(alias, " ").trim();
        return true;
      });
      if (!match) { unknown.push(part); continue; }

      quantity = quantity.replace(/\b(?:de|del|el|la|los|las)\b/g, " ").replace(/\s+/g, " ").trim();
      let amount = match.serving;
      let assumed = true;
      if (quantity) {
        const measured = quantity.match(/^(\d+(?:\.\d+)?|un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|media|medio)\s*(kg|kilos?|kilogramos?|g|gr|gramos?|ml|mililitros?|l|litros?|unidad(?:es)?|porciones|porcion)?$/);
        if (!measured) { unknown.push(part); continue; }
        const value = NUMBER_WORDS[measured[1]] ?? Number(measured[1]);
        const unit = measured[2] || "";
        const liquid = /^(ml|mililitros?|l|litros?)$/.test(unit);
        const mass = /^(kg|kilos?|kilogramos?|g|gr|gramos?)$/.test(unit);
        if (value <= 0 || (liquid && match.unit !== "ml") || (mass && match.unit !== "g")) {
          unknown.push(part); continue;
        }
        const multiplier = /^(kg|kilos?|kilogramos?|l|litros?)$/.test(unit) ? 1000
          : (liquid || mass ? 1 : match.serving);
        amount = value * multiplier;
        assumed = false;
      }
      recognized.push({id:uid(), name:match.name, amount, unit:match.unit,
        kcal:match.kcal, protein:match.protein, assumed});
    }
    return {recognized, unknown};
  }

  function renderPhraseAnalysis(unknown = []) {
    const root = $("phraseAnalysis");
    if (!root) return;
    root.hidden = false;
    root.replaceChildren();
    root.append(node("h3", "", "Ingredientes detectados"));
    root.append(node("p", "", "Estimaciones orientativas. Revisá los gramos o mililitros antes de registrar."));
    if (!phraseDraft.length) root.append(node("p", "phrase-warning", "No reconocimos alimentos de esta frase. Probá nombres más simples o usá el buscador."));
    phraseDraft.forEach(item => {
      const row = node("div", "phrase-item");
      const info = node("div");
      info.append(node("strong", "", item.name));
      const summary = node("small", "", "");
      const refresh = () => summary.textContent = `${fmt(item.kcal * item.amount/100)} kcal · ${fmt(item.protein * item.amount/100)} g proteína${item.assumed ? " · porción estimada" : ""}`;
      refresh(); info.append(summary);
      const amount = document.createElement("input");
      amount.type = "number"; amount.min = "0.1"; amount.step = "any";
      amount.value = String(item.amount);
      amount.setAttribute("aria-label", `Cantidad de ${item.name} en ${item.unit}`);
      amount.title = `Cantidad en ${item.unit}`;
      amount.addEventListener("input", () => {
        item.amount = num(amount.value);
        item.assumed = false;
        refresh(); updatePhraseTotal();
      });
      row.append(info, amount); root.append(row);
    });
    if (unknown.length) root.append(node("p", "phrase-warning", "Sin identificar: " + unknown.join(", ") + ". Agregalos manualmente si los consumiste."));
    const total = node("p", "phrase-total"); total.id = "phraseTotal"; root.append(total);
    if (phraseDraft.length) {
      const add = makeButton("＋ Agregar ingredientes detectados", "button button-primary", () => {
        if (phraseDraft.some(item => !positive(item.amount) || item.amount > 10000)) {
          setText("mealError", "Revisá las cantidades de los ingredientes."); return;
        }
        phraseDraft.forEach(item => mealProducts.push({
          id:uid(), name:item.name, productId:null, amount:item.amount, unit:item.unit,
          calories:item.kcal * item.amount / 100,
          protein:item.protein * item.amount / 100
        }));
        phraseDraft = []; root.hidden = true; root.replaceChildren();
        const description = $("mealDescription");
        if (description) description.value = "";
        $("instantFoodResults")?.replaceChildren();
    clearTimeout(mealSearchTimer); ++searchCounters.meal; $("mealProductResults")?.replaceChildren(); setText("mealProductSearchStatus", "");
        setText("mealError", ""); updatePreview();
      });
      root.append(add);
    }
    updatePhraseTotal();
  }

  function updatePhraseTotal() {
    const valid = phraseDraft.filter(item => positive(item.amount));
    setText("phraseTotal", `Total estimado: ${fmt(valid.reduce((s,i) => s+i.kcal*i.amount/100,0))} kcal · ${fmt(valid.reduce((s,i) => s+i.protein*i.amount/100,0))} g de proteínas`);
  }

  function resetAnalysisReview() {
    analysisRevision++;
    aiDraft = [];
    phraseDraft = [];
    for (const id of ["phraseAnalysis", "aiAnalysis"]) {
      const panel = $(id);
      if (panel) { panel.replaceChildren(); panel.hidden = true; }
    }
  }

  async function analyzeFullMealPhrase() {
    clearTimeout(mealSearchTimer); ++searchCounters.meal; $("mealProductResults")?.replaceChildren(); setText("mealProductSearchStatus", "");
    resetAnalysisReview();
    const revision = analysisRevision;
    const input = $("mealDescription");
    const text = input?.value.trim() || "";
    if (!text) { setText("mealError", "Primero escribí o dictá qué comiste."); return; }
    const parsed = interpretMealPhrase(text);
    let result = null;
    try { result = await tryLocalMealAnalysis(text, parsed); }
    catch { /* Sin la base descargada sigue disponible la revisión por porciones. */ }
    if (revision !== analysisRevision || input.value.trim() !== text) return;
    setText("mealError", "");
    if (result) { showAIResult(result); return; }
    phraseDraft = parsed.recognized;
    renderPhraseAnalysis(parsed.unknown);
  }

  function initializePhraseAnalysis() {
    // Precargar sin bloquear la interfaz.
    getLocalNutrition().catch(() => {});
    bindClick("analyzePhraseButton", analyzeFullMealPhrase);
    $("mealDescription")?.addEventListener("input", resetAnalysisReview);
  }


  // Análisis avanzado mediante servidor local: la clave API nunca va en el navegador.
  let aiDraft = [];
  
  // Análisis de comidas mediante Gemini a través de Render.
 

  
function showAIResult(data) {
  let root = $("aiAnalysis");

  if (!root) {
    root = node("div", "phrase-analysis");
    root.id = "aiAnalysis";

    const button = $("analyzeAIButton");

    if (!button) {
      throw new Error(
        "No se encontró el botón de análisis."
      );
    }

    button.insertAdjacentElement("afterend", root);
  }

  if (!Array.isArray(data.ingredients) ||
      !data.ingredients.length) {
    throw new Error("Gemini no devolvió ingredientes.");
  }

  aiDraft = data.ingredients.map(item => ({
    ...item,
    amount: num(item.amount),
    assumed: Boolean(item.assumed)
  }));

  root.hidden = false;

  function calculateItem(item) {
    const factor = positive(item.amount)
      ? num(item.amount) / 100
      : 0;

    return {
      calories: nonnegative(item.kcal_per_100)
        ? num(item.kcal_per_100) * factor : 0,
      protein: nonnegative(item.protein_per_100)
        ? num(item.protein_per_100) * factor : 0,
      carbs: nonnegative(item.carbs_per_100)
        ? num(item.carbs_per_100) * factor : null,
      fats: nonnegative(item.fats_per_100)
        ? num(item.fats_per_100) * factor : null
    };
  }

  function renderReview() {
    root.replaceChildren();

    root.append(
      node("h3", "", "Revisá tu comida"),
      node(
        "p",
        "helper-text",
        (data.ingredients.every(item => item.nutrition_source === "local_reference")
          ? "Estimación con referencias locales. " : "Gemini estimó estos ingredientes. ") +
        "Corregí las cantidades o eliminá los " +
        "que no consumiste antes de agregarlos."
      )
    );

    if (data.notes) {
      root.append(
        node("p", "phrase-warning", data.notes)
      );
    }

    if (!aiDraft.length) {
      root.append(
        node(
          "p",
          "phrase-warning",
          "Eliminaste todos los ingredientes. " +
          "Volvé a analizar la comida."
        )
      );
      return;
    }

    const totalElement = node(
      "p",
      "phrase-total",
      ""
    );
    totalElement.id = "aiTotal";

    const confirmButton = makeButton(
      "✓ Confirmar y agregar ingredientes",
      "button button-primary",
      confirmIngredients
    );

    function updateTotal() {
      const totals = {
        calories: 0,
        protein: 0,
        carbs: 0,
        fats: 0,
        carbsComplete: true,
        fatsComplete: true
      };

      let valid = true;

      aiDraft.forEach(item => {
        if (!positive(item.amount) ||
            num(item.amount) > 10000) {
          valid = false;
          return;
        }

        const nutrition = calculateItem(item);

        totals.calories += nutrition.calories;
        totals.protein += nutrition.protein;

        if (nutrition.carbs === null) {
          totals.carbsComplete = false;
        } else {
          totals.carbs += nutrition.carbs;
        }

        if (nutrition.fats === null) {
          totals.fatsComplete = false;
        } else {
          totals.fats += nutrition.fats;
        }
      });

      const carbsText = totals.carbsComplete
        ? `${fmt(totals.carbs)} g carb.`
        : "Carbohidratos incompletos";

      const fatsText = totals.fatsComplete
        ? `${fmt(totals.fats)} g grasas`
        : "Grasas incompletas";

      totalElement.textContent =
        `Total estimado: ${fmt(totals.calories)} kcal · ` +
        `${fmt(totals.protein)} g proteínas · ` +
        `${carbsText} · ${fatsText}`;

      confirmButton.disabled = !valid;
    }

    aiDraft.forEach(item => {
      const row = node("div", "phrase-item");

      const info = node("div");
      info.style.flex = "1";
      info.style.minWidth = "0";

      const name = node(
        "strong",
        "",
        item.name +
        (item.brand ? ` (${item.brand})` : "")
      );

      const summary = node("small", "", "");

      
const amountContainer = node("div");

amountContainer.style.cssText = `
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 8px;
  flex-wrap: wrap;
  width: 100%;
  margin-top: 8px;
`;


      
const amountInput = document.createElement("input");

amountInput.type = "number";
amountInput.min = "0.1";
amountInput.max = "10000";
amountInput.step = "any";
amountInput.value = String(item.amount);

amountInput.className = "ai-amount-input";

amountInput.style.cssText = `
  display: block;
  width: 90px;
  min-width: 90px;
  height: 42px;
  padding: 8px 10px;
  border: 1px solid #94a3b8;
  border-radius: 10px;
  background: #ffffff;
  color: #0f172a;
  font-size: 16px;
  font-weight: 600;
  text-align: center;
  box-sizing: border-box;
  opacity: 1;
  visibility: visible;
`;

      const unit = node(
        "span",
        "",
        item.unit || "g"
      );

      const removeButton = makeButton(
        "Eliminar",
        "button button-outline",
        () => {
          aiDraft = aiDraft.filter(
            draft => draft !== item
          );

          renderReview();
        }
      );

      function updateItem() {
        const nutrition = calculateItem(item);

        summary.textContent =
          `${fmt(nutrition.calories)} kcal · ` +
          `${fmt(nutrition.protein)} g proteínas` +
          (item.assumed ? " · cantidad estimada" : "");

        updateTotal();
      }

      amountInput.setAttribute(
        "aria-label",
        `Cantidad de ${item.name} en ${item.unit || "g"}`
      );

      amountInput.addEventListener("input", () => {
        item.amount = num(amountInput.value);
        item.assumed = false;
        updateItem();
      });

      amountContainer.append(
        amountInput,
        unit,
        removeButton
      );

      info.append(name, summary);
      row.append(info, amountContainer);
      root.append(row);

      updateItem();
    });

    root.append(totalElement, confirmButton);
    updateTotal();
  }

  function confirmIngredients() {
    if (!aiDraft.length ||
        aiDraft.some(item =>
          !positive(item.amount) ||
          num(item.amount) > 10000
        )) {
      setText(
        "mealError",
        "Revisá las cantidades antes de confirmar."
      );
      return;
    }

    const newProducts = aiDraft.map(item => {
      const nutrition = calculateItem(item);

      return {
        id: uid(),
        productId: null,
        name: item.name +
          (item.brand ? ` (${item.brand})` : ""),
        amount: num(item.amount),
        unit: item.unit || "g",
        calories: nutrition.calories,
        protein: nutrition.protein,
        carbs: nutrition.carbs,
        fats: nutrition.fats
      };
    });

    mealProducts.push(...newProducts);
    aiDraft = [];

    root.replaceChildren();
    root.hidden = true;

    const description = $("mealDescription");

    if (description) {
      description.value = "";
    }

    $("instantFoodResults")?.replaceChildren();
    clearTimeout(mealSearchTimer); ++searchCounters.meal; $("mealProductResults")?.replaceChildren(); setText("mealProductSearchStatus", "");

    setText("mealError", "");
    updatePreview();
  }

  renderReview();
}

  
// Motor rápido: usa referencias locales y evita solicitudes innecesarias a Gemini.
// Si la frase es ambigua o incompleta, vuelve al análisis de IA existente.
let localNutritionPromise = null;
function getLocalNutrition() {
  if (!localNutritionPromise) {
    localNutritionPromise = fetch('./nutrition_ar.json?v=20261114motor1')
      .then(response => {
        if (!response.ok) throw new Error('Base nutricional no disponible');
        return response.json();
      })
      .then(data => {
        const byName = new Map();
        for (const food of Array.isArray(data.foods) ? data.foods : []) {
          for (const alias of [food.name, ...(food.aliases || [])]) {
            const key = normalize(alias);
            if (key && !byName.has(key)) byName.set(key, food);
          }
        }
        return byName;
      })
      .catch(error => { localNutritionPromise = null; throw error; });
  }
  return localNutritionPromise;
}

async function tryLocalMealAnalysis(description, parsed = interpretMealPhrase(description)) {
  if (!parsed.recognized.length || parsed.unknown.length) return null;
  const byName = await getLocalNutrition();
  const preferred = {
    'huevo': 'huevo crudo',
    'tostada de pan': 'tostadas de pan blanco',
    'arroz cocido': 'arroz blanco cocido',
    'pollo cocido': 'pechuga de pollo cocida',
    'cafe negro': 'cafe negro preparado',
    'leche': 'leche entera',
    'yogur natural': 'yogur natural entero'
  };
  const ingredients = [];
  for (const item of parsed.recognized) {
    const normalized = normalize(item.name);
    const reference = byName.get(normalize(preferred[normalized] || item.name)) || byName.get(normalized);
    if (!reference || !Number.isFinite(Number(reference.kcal_per_100)) ||
        !Number.isFinite(Number(reference.protein_per_100)) ||
        !Number.isFinite(Number(reference.carbs_per_100)) ||
        !Number.isFinite(Number(reference.fats_per_100))) return null;
    // Las unidades de la referencia deben coincidir con las de la porción.
    if (item.unit !== 'g' && item.unit !== 'ml') return null;
    ingredients.push({
      name: reference.name, brand: '', amount: item.amount, unit: item.unit,
      kcal_per_100: Number(reference.kcal_per_100),
      protein_per_100: Number(reference.protein_per_100),
      carbs_per_100: Number(reference.carbs_per_100),
      fats_per_100: Number(reference.fats_per_100),
      assumed: item.assumed, nutrition_source: 'local_reference'
    });
  }
  return { ingredients, notes: 'Cálculo rápido con referencias nutricionales orientativas. Revisá porciones y preparación antes de guardar.' };
}

async function analyzeMealWithAI() {
  const description = $("mealDescription")?.value.trim();

  if (!description || description.length < 3) {
    setText("mealError", "Primero describí tu comida.");
    return;
  }

  if (description.length > 1200) {
    setText("mealError", "La descripción es demasiado larga.");
    return;
  }

  resetAnalysisReview();
  const revision = analysisRevision;
  const button = $("analyzeAIButton");
  const controller = new AbortController();

  // Máximo 35 segundos de espera
  const timeout = setTimeout(() => {
    controller.abort();
  }, 35000);

  if (button) {
    button.disabled = true;
    button.textContent = "Analizando comida...";
  }

  setText("mealError", "");

  try {
    // La base local no bloquea la app: si falla, continuamos con Gemini.
    let localResult = null;
    try { localResult = await tryLocalMealAnalysis(description); }
    catch (localError) { console.info('Motor local no disponible; usando Gemini.', localError); }
    if (revision !== analysisRevision) return;
    if (localResult) {
      showAIResult(localResult);
      return;
    }
    if (button) button.textContent = "Consultando Gemini...";
    const response = await fetch(`${AI_API}/api/analyze`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ description }),
      signal: controller.signal
    });

    const data = await response.json();
    if (revision !== analysisRevision) return;

    if (!response.ok) {
      throw new Error(
        data.error || `Error del servidor (${response.status})`
      );
    }

    if (!Array.isArray(data.ingredients) ||
        !data.ingredients.length) {
      throw new Error(
        "La IA no identificó ingredientes."
      );
    }

    showAIResult(data);

  } catch (error) {
    if (revision !== analysisRevision) return;
    console.error("Error al analizar comida:", error);

    const message = error.name === "AbortError"
      ? "El análisis tardó demasiado. Intentá nuevamente."
      : error.message || "No se pudo analizar la comida.";

    setText("mealError", message);

  } finally {
    clearTimeout(timeout);

    if (button) {
      button.disabled = false;
      button.textContent = "✨ Analizar comida";
    }
  }
}


  // Macronutrientes: no inventar valores cuando la fuente no los informa.
  function renderMacroRings(totals = getDailyTotals()) {
    for (const item of [
      {key:"carbs",count:"carbCount",ring:"carbCircle",value:"totalCarbs",percent:"carbPercent",goal:"carbGoalLabel",ratio:.5,divisor:4},
      {key:"fats",count:"fatCount",ring:"fatCircle",value:"totalFats",percent:"fatPercent",goal:"fatGoalLabel",ratio:.3,divisor:9}
    ]) {
      const target = positive(goal[item.key]) ? num(goal[item.key]) : Math.round(getCalorieGoal() * item.ratio / item.divisor);
      const known = totals.foodCount > 0 && totals[item.count] === totals.foodCount;
      const percentage = known ? calculateProgress(totals[item.key], target) : 0;
      const ring = $(item.ring);
      if (ring) { ring.style.setProperty("--progress", `${percentage}%`); ring.setAttribute("aria-label", `${item.key === 'carbs' ? 'Carbohidratos' : 'Grasas'}: ${known ? fmt(totals[item.key]) + ' gramos' : 'sin datos'}`); }
      setText(item.value, known ? `${fmt(totals[item.key])} g` : "—");
      setText(item.percent, known ? `${Math.round(percentage)}%` : "Sin datos");
      setText(item.goal, fmt(target));
    }
    const incomplete = totals.foodCount > 0 && (totals.carbCount < totals.foodCount || totals.fatCount < totals.foodCount);
    setText("macroDataNote", incomplete ? "El guion indica que falta información de uno o más alimentos para calcular ese total." : "Los carbohidratos y grasas se calculan a partir de los datos nutricionales disponibles.");
  }

    
function renderSteps() {
  const value = stepsByDate[today()];
  const recorded = Number.isInteger(value) && value >= 0;

  if (!recorded) {
    setText(
      "stepsResult",
      "Todavía no registraste pasos hoy."
    );
  } else {
    // Parámetros iniciales de estimación
    const pesoKg = 89;
    const longitudPasoMetros = 0.70;

    // Distancia recorrida estimada
    const distanciaKm =
      (value * longitudPasoMetros) / 1000;

    // Aproximación de calorías activas caminando
    // en terreno plano: 0.5 kcal / kg / km
    const calorias =
      pesoKg * distanciaKm * 0.5;

    setText(
      "stepsResult",
      `${fmt(value)} pasos registrados hoy\n` +
      `Distancia estimada: ${fmt(distanciaKm)} km\n` +
      `🔥 Calorías quemadas caminando: ` +
      `aprox. ${Math.round(calorias)} kcal`
    );

    const result = $("stepsResult");

    if (result) {
      result.style.whiteSpace = "pre-line";
      result.style.lineHeight = "1.8";
    }
  }

  if ($("stepsInput")) {
    $("stepsInput").value = recorded
      ? String(value)
      : "";
  }

  if ($("stepsClear")) {
    $("stepsClear").hidden = !recorded;
  }
}

    
  function initializeSteps() {
    $("stepsForm")?.addEventListener("submit", event => {
      event.preventDefault();
      const raw = $("stepsInput")?.value?.trim() || "";
      const value = Number(raw);
      if (raw === "" || !Number.isInteger(value) || value < 0 || value > 100000) {
        setText("stepsResult", "Ingresá un número entero entre 0 y 100.000."); return;
      }
      const previous = {...stepsByDate};
      const date = today();
      stepsByDate[date] = value;
      if (!write(KEYS.steps, stepsByDate, { date, steps: value })) { stepsByDate = previous; return; }
      renderSteps();
      document.dispatchEvent(new Event("calorietrack:steps-updated"));
    });
    $("stepsClear")?.addEventListener("click", () => {
      const previous = {...stepsByDate};
      const date = today();
      delete stepsByDate[date];
      if (!write(KEYS.steps, stepsByDate, { remove: date })) { stepsByDate = previous; return; }
      renderSteps(); document.dispatchEvent(new Event("calorietrack:steps-updated"));
    });
    document.addEventListener("visibilitychange", () => { if (!document.hidden) renderSteps(); });
    renderSteps();
  }

  function initialize() {
    initializeSteps();
    /* ------------------------------------------
       ABRIR FORMULARIOS
    ------------------------------------------ */

    bindClick(
      "openMealModal",
      () => openModal("mealModal")
    );

    bindClick(
      "dashboardAddMeal",
      () => openModal("mealModal")
    );

    bindClick(
      "openGoalModal",
      () => {
        for (const [id, field] of Object.entries({
          goalWeight: "weight", goalHeight: "height", goalAge: "age",
          goalSex: "sex", goalActivity: "activity", goalType: "goalType"
        })) {
          const input = $(id);
          if (input && goal[field] !== undefined && goal[field] !== null) {
            input.value = String(goal[field]);
          }
        }
        openModal("goalModal");
      }
    );

    bindClick("favoriteSelected", () => favoriteProduct(selectedProduct));
    bindClick("mealManualButton", () => openProductForm());
    bindClick("productAIWeb", () => productAI("web"));
    bindClick("productAIPhoto", () => $("productAIFile").click());
    $("productAIFile")?.addEventListener("change", event => {const file=event.target.files?.[0]; if(file) productAI("photo",file); event.target.value="";});

    bindClick(
      "openProductModal",
      () => openProductForm()
    );

    /* ------------------------------------------
       CERRAR MODALES
    ------------------------------------------ */

   /* ============================================
   CERRAR VENTANAS EMERGENTES
============================================ */

document.addEventListener("click", event => {
      const target = event.target;
      if (!(target instanceof Element)) return;

      const closeButton = target.closest(
        '[data-close], [data-close-modal], .modal-close, .close-modal, .close-btn, .btn-close'
      );

      if (closeButton) {
        const modal = closeButton.closest(".modal");
        if (modal) {
          event.preventDefault();
          closeModal(modal.id);
        }
        return;
      }

      // Cerrar al pulsar el fondo oscuro del modal.
      const backdrop = target.closest(".modal-backdrop");
      if (backdrop) {
        const modal = backdrop.closest(".modal");
        if (modal) closeModal(modal.id);
      }
    });

    document.querySelectorAll(
      ".modal"
    ).forEach(modal => {
      modal.addEventListener(
        "click",
        event => {
          if (event.target === modal) {
            closeModal(modal.id);
          }
        }
      );
    });

    document.addEventListener(
      "keydown",
      event => {
        if (event.key !== "Escape") return;

        [
          "mealModal",
          "goalModal",
          "productModal"
        ].forEach(closeModal);
      }
    );

    /* ------------------------------------------
       BUSCADORES
    ------------------------------------------ */

    bindClick(
      "searchProductButton",
      () => searchProducts(false)
    );

    bindClick(
      "mealProductSearchButton",
      () => searchProducts(true)
    );

    const productSearch = $("productSearch");
    // OFF limits searches to 10/min/IP: do not search remotely on each keystroke.
    // Local suggestions are instant; online search runs on button or Enter.
    function bindLocalSuggestions(input, inMeal) {
      if (!input) return;
      const kind = inMeal ? "meal" : "main";
      const resultsId = inMeal ? "mealProductResults" : "productResults";
      const statusId = inMeal ? "mealProductSearchStatus" : "productSearchStatus";
      input.addEventListener("input", () => {
        ++searchCounters[kind];
        if (inMeal) clearTimeout(mealSearchTimer);
        const query = input.value.trim();
        if (query.length < 2) {
          const results = $(resultsId);
          if (results) results.replaceChildren();
          setText(statusId, "");
          return;
        }
        const sequence = searchCounters[kind];
        renderProductResults(resultsId, localSearch(query));
        if(!offCatalog.size)catalogReady.then(() => { if (offCatalog.size && sequence === searchCounters[kind]) renderProductResults(resultsId, localSearch(query)); });
        setText(statusId, inMeal ? "Buscando coincidencias…" : "Presioná Buscar para ampliar los resultados en línea.");
        if (inMeal && query.length >= 3 && query.length <= 100 && !/[,;]|\b(comi|desayune|almorce|cene)\b/.test(normalize(query))) {
          mealSearchTimer = setTimeout(() => {
            if (sequence === searchCounters[kind] && input.value.trim() === query) searchProducts(true);
          }, Math.max(900, 7000 - (Date.now() - lastMealOnline)));
        } else if (inMeal) setText(statusId, "Escribí tres caracteres o presioná Buscar.");
      });
    }
    bindLocalSuggestions(productSearch, false);
    bindLocalSuggestions($("mealDescription"), true);

    if (productSearch) {
      productSearch.addEventListener(
        "keydown",
        event => {
          if (event.key === "Enter") {
            event.preventDefault();
            searchProducts(false);
          }
        }
      );
    }

    const mealSearch = $("mealDescription");

    if (mealSearch) {
      mealSearch.addEventListener(
        "keydown",
        event => {
          if (event.key === "Enter") {
            event.preventDefault();
            searchProducts(true);
          }
        }
      );
    }

    initializeVoiceInput();
    initializePhraseAnalysis();
    bindClick("analyzeAIButton", analyzeMealWithAI);

    /* ------------------------------------------
       SUGERENCIAS DE ALIMENTOS
    ------------------------------------------ */

    const mealDescription = $("mealDescription");

    if (mealDescription) mealDescription.addEventListener("input", updatePreview);

    /* ------------------------------------------
       PRODUCTO SELECCIONADO
    ------------------------------------------ */

    const selectedAmount = $(
      "selectedProductAmount"
    );

    $("selectedProductUnit")?.addEventListener("change", syncConsumptionUnits);
    $("selectedProductWeight")?.addEventListener("input", () => { updateSelectedProductNutrition(); updatePreview(); });
    if (selectedAmount) {
      selectedAmount.addEventListener(
        "input",
        () => {
          updateSelectedProductNutrition();
          updatePreview();
        }
      );
    }

    bindClick(
      "addSelectedProduct",
      addSelectedProductToMeal
    );

    /* ------------------------------------------
       FORMULARIOS
    ------------------------------------------ */

    bindSubmit(
      "mealForm",
      event => {
        saveMeal(event);
        refreshCircularDashboard();
      }
    );

    bindSubmit(
      "productForm",
      saveManualProduct
    );

    bindSubmit(
      "goalForm",
      event => {
        saveGoal(event);
        refreshCircularDashboard();
      }
    );

    const reference = $("newProductReference");

    if (reference) {
      reference.addEventListener(
        "change",
        updateReference
      );
    }

    /* ------------------------------------------
       ESCÁNER
    ------------------------------------------ */

    bindClick(
      "scanButton",
      startScanner
    );

    bindClick(
      "stopScanner",
      stopScanner
    );

    /* ------------------------------------------
       SEGUIMIENTO DE AGUA
    ------------------------------------------ */

    createWaterTracker();

    /* ------------------------------------------
       MOSTRAR DATOS GUARDADOS
    ------------------------------------------ */

    updateReference();

    refreshAll();

    console.log(
      "CalorieTrack: inicialización completada."
    );
  }

  /* ============================================
     INICIAR LA APLICACIÓN
  ============================================ */

  if (document.readyState === "loading") {
    document.addEventListener(
      "DOMContentLoaded",
      initialize,
      { once: true }
    );
  } else {
    initialize();
  }

})();
