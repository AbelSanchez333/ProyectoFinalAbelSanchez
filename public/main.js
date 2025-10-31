const token = localStorage.getItem('token');
const role = localStorage.getItem('role');
const name = localStorage.getItem('name');
const who = document.getElementById('who');
const loginBtn = document.getElementById('loginBtn');
const logoutBtn = document.getElementById('logoutBtn');

if(token){
  who.textContent = name ? name : 'Usuario';
  loginBtn && (loginBtn.style.display='none');
  logoutBtn && (logoutBtn.style.display='inline-block');
}else{
  who.textContent = 'Invitado';
}

logoutBtn?.addEventListener('click', ()=>{
  localStorage.clear();
  location.reload();
});

let mySubsSet = new Set();

async function loadMySubsSet(){
  if(!token){ mySubsSet = new Set(); return; }
  const res = await fetch('/api/my/subscriptions', {
    headers: { 'Authorization':'Bearer ' + token }
  });
  const data = await res.json();
  mySubsSet = new Set(data.map(s => s.EventId));
  renderMySubs(data);
}

function renderMySubs(data){
  const container = document.getElementById('subs');
  if(!token){
    container.innerHTML = '<div class="small">Inicia sesión para ver tus inscripciones.</div>';
    return;
  }
  container.innerHTML = '';
  data.forEach(s => {
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `
      <div class="row" style="justify-content:space-between">
        <div>
          <strong>${s.Title}</strong>
          <div class="meta">${s.EventDate} ${s.StartTime ? ('• ' + s.StartTime) : ''} • ${s.Location}</div>
        </div>
        <span class="badge">Suscrito</span>
      </div>
    `;
    container.appendChild(card);
  });
}

async function loadEvents(){
  // primero cargo mis suscripciones para saber qué ocultar
  await loadMySubsSet();

  const res = await fetch('/api/events');
  const data = await res.json();
  const container = document.getElementById('events');
  container.innerHTML = '';

  data.forEach(ev => {
    const suscrito = mySubsSet.has(ev.EventId);
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `
      <div class="event">
        <div style="flex:1">
          <h3>${ev.Title}</h3>
          <div class="meta">${ev.EventDate} ${ev.StartTime ? ('• ' + ev.StartTime) : ''} • ${ev.Location}</div>
          <p>${ev.Description ? ev.Description : ''}</p>
          <div class="row">
            ${
              suscrito
              ? '<span class="badge">Suscrito</span>'
              : `<button class="btn btn-primary" data-id="${ev.EventId}">Suscribirme</button>`
            }
            <a class="btn btn-ghost" target="_blank"
               href="https://twitter.com/intent/tweet?text=${encodeURIComponent('Me inscribí a '+ev.Title+' el '+ev.EventDate+' en '+ev.Location)}">
               Compartir
            </a>
          </div>
        </div>
      </div>
    `;
    container.appendChild(card);

    if(!suscrito){
      const btn = card.querySelector('button');
      btn.addEventListener('click', ()=> subscribe(ev.EventId));
    }
  });
}

async function subscribe(eventId){
  if(!token){
    alert('Inicia sesión para suscribirte.');
    location.href='login.html';
    return;
  }
  const res = await fetch(`/api/events/${eventId}/subscribe`, {
    method:'POST',
    headers:{
      'Content-Type':'application/json',
      'Authorization': 'Bearer ' + token
    }
  });
  const data = await res.json();
  if(res.ok){
    alert('¡Inscripción realizada! Te enviamos un correo con los detalles.');
    // recarga lista y tus suscripciones
    await loadEvents();
  }else{
    alert(data.error || 'No se pudo completar la inscripción.');
  }
}

loadEvents();
