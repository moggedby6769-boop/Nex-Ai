const tg = window.Telegram?.WebApp;
tg?.ready();
tg?.expand();
tg?.setHeaderColor?.('#090b12');
tg?.setBackgroundColor?.('#090b12');
const products = {
  stars:{title:'Telegram Stars',kicker:'TELEGRAM',description:'Пополнение Telegram Stars. Выбери пакет, чтобы продолжить.',art:'✦',label:'Telegram username',placeholder:'@username',choices:[['100 Stars','Пакет 100'],['250 Stars','Пакет 250'],['500 Stars','Пакет 500'],['1000 Stars','Пакет 1000']]},
  premium:{title:'Telegram Premium',kicker:'TELEGRAM',description:'Подписка Telegram Premium. Выбери подходящий срок.',art:'✧',label:'Telegram username',placeholder:'@username',choices:[['3 месяца','90 дней'],['6 месяцев','180 дней'],['12 месяцев','365 дней']]},
  steam:{title:'Steam Wallet',kicker:'GAMING',description:'Пополнение Steam Wallet. Выбери сумму пополнения.',art:'◉',label:'Steam account name',placeholder:'Steam username',choices:[['$5','5 USD'],['$10','10 USD'],['$20','20 USD'],['$50','50 USD']]},
};
let selectedProduct = null;
let selectedChoice = null;
const dialog = document.getElementById('productDialog');
const choices = document.getElementById('choices');
function openProduct(type){
  const item=products[type]; if(!item)return;
  selectedProduct=type; selectedChoice=null;
  document.getElementById('dialogArt').textContent=item.art;
  document.getElementById('dialogKicker').textContent=item.kicker;
  document.getElementById('dialogTitle').textContent=item.title;
  document.getElementById('dialogDescription').textContent=item.description;
  document.getElementById('accountLabel').textContent=item.label;
  document.getElementById('accountInput').placeholder=item.placeholder;
  document.getElementById('accountInput').value='';
  choices.innerHTML='';
  item.choices.forEach(([name,sub],i)=>{
    const b=document.createElement('button');b.className='choice';b.innerHTML=name+'<small>'+sub+'</small>';
    b.addEventListener('click',()=>{selectedChoice=i;choices.querySelectorAll('.choice').forEach(x=>x.classList.remove('selected'));b.classList.add('selected');});
    choices.appendChild(b);
  });
  dialog.showModal();
}
document.querySelectorAll('[data-product]').forEach(card=>card.addEventListener('click',()=>openProduct(card.dataset.product)));
document.querySelectorAll('[data-category]').forEach(button=>button.addEventListener('click',()=>{
  document.querySelectorAll('[data-category]').forEach(x=>x.classList.toggle('active',x===button));
  document.querySelectorAll('[data-product]').forEach(card=>{card.hidden=button.dataset.category!=='all'&&card.dataset.product!==button.dataset.category;});
}));
document.getElementById('continueButton').addEventListener('click',()=>{
  if(selectedChoice===null){tg?.showAlert?.('Сначала выбери пакет.');if(!tg)alert('Сначала выбери пакет.');return;}
  const account=document.getElementById('accountInput').value.trim();
  if(!account){tg?.showAlert?.('Укажи username аккаунта.');if(!tg)alert('Укажи username аккаунта.');return;}
  const item=products[selectedProduct];
  const summary={product:selectedProduct,choice:item.choices[selectedChoice][0],account};
  tg?.HapticFeedback?.impactOccurred?.('light');
  const msg='Выбрано: '+item.title+' · '+summary.choice+' · Аккаунт: '+account+'. Подключение оформления заказов будет следующим этапом.';
  tg?.showAlert?.(msg);
  if(!tg)alert(msg);
});
document.getElementById('profileButton').addEventListener('click',()=>{tg?.showAlert?.('Профиль и история заказов появятся после подключения бота.');if(!tg)alert('Профиль и история заказов появятся после подключения бота.');});
