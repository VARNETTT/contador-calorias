global.window={}
const assert=require('node:assert/strict')
class E extends EventTarget{
 constructor(){super();this.style={};this.value='';this.btn=null}
 setAttribute(){} closest(){return this} append(b){this.btn=b} after(panel){this.panel=panel}click(){this.dispatchEvent(new Event('click'))}
}
const dom={productSearch:new E,mealDescription:new E,searchProductButton:new E,mealProductSearchButton:new E}
global.document={getElementById:id=>dom[id],createElement:()=>new E}
require('../buscador-ar.js')
for(const [id,action] of [['productSearch','searchProductButton'],['mealDescription','mealProductSearchButton']]){
 const e=dom[id];let clicks=0;dom[action].addEventListener('click',()=>clicks++)
 for (const [q,s] of [['alfajor havana','alfajor Havanna'],['alfajor milak','alfajor Milka'],['leche serensima','leche Serenísima'],['alfajor milca','alfajor Milka'],['alfajor milka',''],['leche La Serenísima',''],['7791875000013',''],['2 huevos y arroz',''],['',''],['lech','leche'],['galletita',''],['leche de coco','']]){
 e.value=q;e.dispatchEvent(new Event('input'));assert.equal(e.value,q);assert.equal(e.panel.btn.textContent,s?'¿Quisiste decir «'+s+'»?':'',q)
 if(s){e.panel.btn.click();assert.equal(e.value,s);assert.equal(e.panel.style.display,'none')}
 }
 assert.equal(clicks,5); console.log(id,'OK')
}
